using System;
using System.Diagnostics;
using System.Linq;
using System.Threading;

namespace PonteCatraca
{
    /// Cadastro de digital pela própria catraca, como era no Secullum.
    ///
    /// No modo online o menu da catraca fica com o programa do PC. Por isso a ponte conduz o cadastro:
    ///   1. a recepção digita a senha de cadastro (config.json, "codigoCadastro") e confirma;
    ///   2. o visor pede o número do aluno: digita o RA e confirma;
    ///   3. a catraca pede o dedo (o módulo LC captura sozinho as vezes que precisa);
    ///   4. a digital é copiada para a outra catraca pela rotina de cópia de digitais.
    /// O teclado nunca libera a catraca. Comandos conferidos com o exemplo oficial
    /// (FrmBioController6xx.CadastrarBioInner1Dedo / inserirTemplateUsr, SDK 6.0.2).
    public partial class CatracaEasyInner
    {
        /// Ligado só com uma senha numérica de 6 a 8 dígitos (o valor de exemplo "TROQUE-AQUI" deixa desligado).
        bool CadastroLigado
        {
            get
            {
                var s = cfg.codigoCadastro ?? "";
                return s.Length >= 6 && s.Length <= 8 && s.All(char.IsDigit);
            }
        }

        void TratarTeclado(Estado e, string digitado)
        {
            if (!CadastroLigado) { Rearmar(e); return; }

            if (!e.esperandoNumeroCadastro)
            {
                if (digitado != cfg.codigoCadastro)
                {
                    Log.Aviso("Catraca " + e.numero + ": senha de cadastro errada.");
                    Rearmar(e);
                    EasyInner.EnviarMensagemTemporariaOnLine(e.numero, 0, Linhas("USE A DIGITAL", ""), 3);
                    return;
                }
                Log.Info("Catraca " + e.numero + ": cadastro de digital iniciado (senha correta).");
                e.esperandoNumeroCadastro = true;
                e.desdeSenha.Restart();
                EasyInner.EnviarMensagemPadraoOnLine(e.numero, 0, Linhas("CADASTRO", "NUMERO DO ALUNO"));
                Ok(EasyInner.EnviarFormasEntradasOnLine(e.numero, 8, 1, FORMA_SO_TECLADO, 20, 17), "EnviarFormasEntradasOnLine");
                return;
            }

            var ra = digitado.TrimStart('0');
            if (ra.Length == 0)
            {
                Log.Info("Catraca " + e.numero + ": cadastro cancelado (número vazio).");
                Rearmar(e);
                return;
            }
            Cadastrar(e, ra);
        }

        void Cadastrar(Estado e, string ra)
        {
            int tipo = e.tipoBio < 0 ? 1 : e.tipoBio;
            Log.Info("Catraca " + e.numero + ": cadastrando a digital do aluno " + ra + ".");
            bool ok = Capturar(e, tipo, 0, ra, "COLOQUE O DEDO");
            // No módulo LN o exemplo oficial pede o mesmo dedo duas vezes; o LC captura sozinho.
            if (ok && tipo == 0) ok = Capturar(e, tipo, 3, ra, "DE NOVO");

            Rearmar(e);
            if (ok)
            {
                Log.Info("Catraca " + e.numero + ": digital do aluno " + ra + " cadastrada.");
                EasyInner.AcionarBipCurto(e.numero);
                EasyInner.EnviarMensagemTemporariaOnLine(e.numero, 0, Linhas("CADASTRADO", "ALUNO " + ra), 4);
                semDigital.Remove(ra);
                // Copia para as outras catracas na próxima folga (a cópia espera 20 s sem dedo).
                foreach (var outra in catracas.Where(o => o.numero != e.numero && o.tipoBio == e.tipoBio))
                    tarefasDigitais.Enqueue(new TarefaDigital { usuario = ra, origem = e.numero, destino = outra.numero });
                if (cfg.backupDigitais) tarefasDigitais.Enqueue(new TarefaDigital { usuario = ra, origem = e.numero, destino = 0 });
            }
            else
            {
                EasyInner.AcionarBipLongo(e.numero);
                EasyInner.EnviarMensagemTemporariaOnLine(e.numero, 0, Linhas("NAO CADASTROU", "TENTE DE NOVO"), 4);
            }
        }

        /// Pede uma captura à catraca e espera o resultado (até 40 s). Enquanto isso a outra catraca não é atendida:
        /// o cadastro é raro e feito pela recepção.
        bool Capturar(Estado e, int tipo, byte etapa, string ra, string linha1)
        {
            EasyInner.EnviarMensagemPadraoOnLine(e.numero, 0, Linhas(linha1, "ALUNO " + ra));
            var r = EasyInner.RequisitarCadastrarUsuarioLeitorInnerBio(e.numero, tipo, etapa, ra);
            if (r != EasyInner.RET_COMANDO_OK)
            {
                Log.Aviso("Catraca " + e.numero + ": a catraca não aceitou o pedido de cadastro (retorno " + r + ").");
                return false;
            }
            Thread.Sleep(2000);
            var t = Stopwatch.StartNew();
            do
            {
                r = EasyInner.RespostaCadastrarUsuarioLeitorInnerBio(e.numero);
                if (r == EasyInner.RET_COMANDO_OK) return true;
                Thread.Sleep(300);
            } while (t.Elapsed.TotalSeconds < 40);
            Log.Aviso("Catraca " + e.numero + ": captura da digital do aluno " + ra + " não concluiu (retorno " + r + ").");
            return false;
        }
    }
}
