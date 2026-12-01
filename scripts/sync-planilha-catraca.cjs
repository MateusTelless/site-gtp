// Sincroniza a planilha "GETEPE - Alunos" (aba Alunos 2027) com o banco D1 (getepe-db).
// Regra igual à aba Cobranças do Painel v3: parcela vencida = passou do dia escrito em DATA sem PAGO completo
// (sem data, último dia do mês). Uso: node sync.cjs planilha.json d1.json [hoje AAAA-MM-DD] > saída
// Gera sync.sql (baixas e situação) e mostra o resumo. Não grava nada no banco sozinho.
const fs = require('fs');
const [,, fPlan, fD1, hojeArg] = process.argv;
const plan = JSON.parse(fs.readFileSync(fPlan, 'utf8'));
const d1raw = JSON.parse(fs.readFileSync(fD1, 'utf8').replace(/^﻿/, ''));
const D1 = Array.isArray(d1raw) ? d1raw[0].results : d1raw.results;
const hoje = hojeArg || new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const now = new Date().toISOString();
const MESN = { JANEIRO: 1, FEVEREIRO: 2, 'MARÇO': 3, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6, JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12 };
const money = s => { s = String(s || '').replace(/[R$\s]/g, ''); if (!s) return 0; if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else if (/\.\d{3}\.\d{2}$/.test(s)) s = s.replace(/\.(?=\d{3}\.)/g, ''); const v = parseFloat(s); return isFinite(v) ? v : 0; };
function vencDe(mes, dt) { let y = +mes.slice(0, 4); const bm = +mes.slice(5, 7), m = String(dt || '').match(/^(\d{1,2})\/(\d{1,2})/);
  if (m) { const dd = +m[1], mm = +m[2]; if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) { if (mm < bm - 6) y++; else if (mm > bm + 6) y--; return y + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0'); } }
  return new Date(Date.UTC(y, bm, 0)).toISOString().slice(0, 10); }
// blocos de mês: cab[k] corresponde à coluna k+2 da linha compacta
const blocos = []; plan.cab.forEach((t, k) => { const m = String(t || '').trim().toUpperCase().match(/^([A-ZÇ]+)\s*\/\s*(\d{2})$/); if (m && MESN[m[1]]) blocos.push({ mes: '20' + m[2] + '-' + String(MESN[m[1]]).padStart(2, '0'), c: k + 2 }); });
const sitKey = s => { const k = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); return /DESLIG|DELIG|CANCEL/.test(k) ? 'DESLIGADO' : k === 'ATIVO' ? 'ATIVO' : 'OUTRA'; };
const metodo = f => /CART|CAR\b/i.test(f) && !/PIX/i.test(f) ? 'cartao' : /PIX/i.test(f) ? 'pix' : 'outro';
const planilha = new Map();
for (const r of plan.rows) {
  const ra = String(r[0] || '').trim(); if (!ra) continue;
  const parc = blocos.map(b => { const v = money(r[b.c + 1]); if (!(v > 0)) return null; const pago = money(r[b.c + 2]), dt = String(r[b.c] || '').trim(), forma = String(r[b.c + 3] || '').trim();
    const venc = vencDe(b.mes, dt), quit = pago >= v - 0.5; return { mes: b.mes, dt, v, pago, forma, venc, quit, vencida: !quit && venc < hoje }; }).filter(Boolean);
  planilha.set(ra, { ra, sit: String(r[1] || '').trim(), key: sitKey(r[1]), parc, pagoTotal: parc.reduce((t, p) => t + p.pago, 0) });
}
// banco: agrupa por aluno
const banco = new Map();
for (const x of D1) { if (!x.ra) continue; let a = banco.get(x.ra); if (!a) banco.set(x.ra, a = { sid: x.sid, sst: x.sst, enr: new Map(), inst: [] });
  if (x.eid && !a.enr.has(x.eid)) a.enr.set(x.eid, { id: x.eid, st: x.est, orig: x.eorig });
  if (x.iid && x.est !== 'cancelada' && x.ist !== 'cancelada') a.inst.push(x); }
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const sql = [], log = { baixas: [], datas: 0, status: [], semBanco: [], duvida: [], ativadas: [], semContrato: [] };
for (const p of planilha.values()) {
  const a = banco.get(p.ra); if (!a) { log.semBanco.push(p.ra); continue; }
  // situação
  if (p.key === 'DESLIGADO' && a.sst === 'ativo') { sql.push(`UPDATE students SET status='inativo' WHERE id=${q(a.sid)}`); for (const e of a.enr.values()) if (e.st !== 'cancelada') sql.push(`UPDATE enrollments SET status='cancelada',status_reason='Desligado na planilha Alunos 2027',updated_at=${q(now)} WHERE id=${q(e.id)}`); log.status.push(p.ra + ' desligado'); }
  if (p.key === 'OUTRA') log.duvida.push(p.ra + ' (' + p.sit + ')');
  // Matrícula do site com contrato assinado ("aguardando_pagamento") e pagamento lançado na planilha:
  // passa para "aguardando_biometria", como o site faz quando o pagamento entra pelo serviço de cobrança.
  if (p.key !== 'DESLIGADO' && p.pagoTotal > 0) for (const e of a.enr.values()) {
    if (e.st === 'aguardando_pagamento') { sql.push(`UPDATE enrollments SET status='aguardando_biometria',updated_at=${q(now)} WHERE id=${q(e.id)} AND status='aguardando_pagamento'`); e.st = 'aguardando_biometria'; log.ativadas.push(p.ra); }
    else if (e.st === 'aguardando_assinatura') log.semContrato.push(p.ra);
  }
  // baixas: o que a planilha mostra como pago cobre as parcelas do banco em ordem de vencimento
  const inst = a.inst.slice().sort((x, y) => x.due_on < y.due_on ? -1 : 1);
  if (!inst.length) { a.depois = inst; continue; }
  // Só compara o mesmo período: o banco tem as parcelas do Lexus a partir de setembro; a planilha vem desde junho.
  const ini = new Date(inst[0].due_on + 'T12:00:00Z'); ini.setUTCDate(ini.getUTCDate() - 25); const desde = ini.toISOString().slice(0, 10);
  const parcJanela = p.parc.filter(x => x.venc >= desde);
  let credito = Math.round(parcJanela.reduce((t, x) => t + x.pago, 0) * 100) - inst.reduce((t, i) => t + (i.ist === 'paga' ? i.amount_cents : 0), 0);
  const abertas = inst.filter(i => i.ist === 'aberta');
  const formaPix = p.parc.filter(x => x.pago > 0).map(x => x.forma).pop() || '';
  for (const i of abertas) {
    if (credito >= i.amount_cents - 100) { credito -= i.amount_cents;
      const pid = 'planilha-' + i.iid;
      sql.push(`UPDATE installments SET status='paga',updated_at=${q(now)} WHERE id=${q(i.iid)} AND status='aberta'`);
      sql.push(`INSERT OR IGNORE INTO payments(id,installment_id,amount_cents,fee_cents,method,paid_on,status,origin,provider_ref,recorded_by,note,created_at) VALUES(${q(pid)},${q(i.iid)},${i.amount_cents},0,${q(metodo(formaPix))},${q(hoje)},'confirmado','planilha',${q(pid)},'sync-planilha','Baixa conforme a planilha Alunos 2027',${q(now)})`);
      log.baixas.push(p.ra + ' ' + i.due_on + ' ' + (i.amount_cents / 100).toFixed(2));
      i.ist = 'paga';
    } else break;
  }
  // vencimentos: as parcelas que continuam abertas passam a ter as datas da planilha (como na aba Cobranças)
  // Só mexe nas próximas (até 45 dias), que são as que decidem o bloqueio.
  const ate = new Date(hoje + 'T12:00:00Z'); ate.setUTCDate(ate.getUTCDate() + 45); const ateS = ate.toISOString().slice(0, 10);
  const restoBanco = inst.filter(i => i.ist === 'aberta'), restoPlan = parcJanela.filter(x => !x.quit);
  restoBanco.forEach((i, k) => { const pp = restoPlan[k]; if (pp && pp.venc !== i.due_on && (pp.venc < ateS || i.due_on < ateS)) { sql.push(`UPDATE installments SET due_on=${q(pp.venc)},updated_at=${q(now)} WHERE id=${q(i.iid)}`); i.due_on = pp.venc; log.datas++; } });
  a.depois = inst;
}
fs.writeFileSync(__dirname + '/sync.sql', sql.map(s => s + ';').join('\n'), 'utf8');
// resultado esperado na catraca (tolerância de 5 dias), comparado com a aba Cobranças
const lim = new Date(hoje + 'T12:00:00Z'); lim.setUTCDate(lim.getUTCDate() - 5); const limite = lim.toISOString().slice(0, 10);
const bloqueados = [], difs = [];
for (const p of planilha.values()) { const a = banco.get(p.ra); if (!a || p.key === 'DESLIGADO') continue;
  const venceuBanco = (a.depois || []).some(i => i.ist === 'aberta' && i.due_on < limite);
  const venceuPlan = p.parc.some(x => !x.quit && x.venc < limite);
  if (venceuBanco) bloqueados.push(p.ra);
  if (venceuBanco !== venceuPlan) difs.push(p.ra + ' banco=' + venceuBanco + ' planilha=' + venceuPlan); }
console.log(JSON.stringify({ hoje, limite, comandos: sql.length, baixas: log.baixas.length, datasAjustadas: log.datas, desligados: log.status, semBanco: log.semBanco, duvida: log.duvida, pagasAguardandoDigital: log.ativadas, pagasSemContratoAssinado: log.semContrato, bloqueadosPorAtraso: bloqueados, diferencasComPlanilha: difs, amostraBaixas: log.baixas.slice(0, 15) }, null, 1));
