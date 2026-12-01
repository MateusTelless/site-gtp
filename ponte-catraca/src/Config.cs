using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;

namespace PonteCatraca
{
    public class Config
    {
        // Worker
        public string urlApi = "https://SEU-DOMINIO/api/catraca";
        public string token = "";
        public int intervaloSyncSegundos = 60;

        // Catraca
        public string modoCatraca = "easyinner";   // "easyinner" ou "simulada"
        // Número de cada catraca (Inner nº, o mesmo da tela de equipamentos do Secullum). O GTP tem duas: [1, 2].
        public List<int> inners = new List<int>();
        public int numeroInner = 1;                 // usado só se "inners" estiver vazio (configuração antiga)
        public string ipCatraca = "192.168.0.100";  // só para referência no log; a DLL acha cada Inner pelo número
        public int portaCatraca = 3570;
        public int tempoLiberacaoSegundos = 5;
        // false: o dedo libera só a entrada (a saída do GTP já é livre na catraca).
        // true: o dedo libera os dois sentidos (para catracas que pedem o dedo também na saída).
        public bool liberarSaidaSempre = false;
        // Números das catracas montadas "invertidas" (CatInvertida no SDK da Topdata): o que a placa chama de saída
        // é a entrada do prédio. No GTP é a catraca 2: no Secullum ela tem Leitor 1 = "Entrada e saída invertidas".
        // O visor mostra "CATRACA n" para identificar cada uma.
        public List<int> catracasInvertidas = new List<int>();
        // Como liberar a entrada numa catraca invertida: "entradaInvertida" (LiberarCatracaEntradaInvertida, como no
        // exemplo oficial para leitor invertido) ou "saida" (LiberarCatracaSaida), caso a primeira não destrave.
        public string liberarInvertidaCom = "entradaInvertida";
        // Comando de liberar a entrada por catraca, quando o padrão não destrava o braço certo.
        // Ex.: { "1": "saida", "2": "saida" }. Valores: entrada, saida, entradaInvertida, saidaInvertida.
        public Dictionary<string, string> comandoLiberar = new Dictionary<string, string>();
        // Deixa cadastrar digital pelo menu da própria catraca (como hoje: menu, número, dedo 3 vezes).
        public bool permitirCadastroNaCatraca = true;
        // Senha que a recepção digita no teclado da catraca para cadastrar digital (6 a 8 números).
        // Com o valor de exemplo o cadastro pela catraca fica desligado.
        public string codigoCadastro = "TROQUE-AQUI";
        public int qtdDigitosCodigo = 14;

        // Códigos que sempre passam (professores, equipe), mesmo sem internet
        public List<string> codigosSempreLiberados = new List<string>();

        // Digitais: a ponte copia de uma catraca para a outra o que estiver faltando (cadastro feito numa só).
        // As digitais nunca saem da rede da escola: vão de catraca para catraca, com cópia de segurança em dados\digitais.
        public bool sincronizarDigitais = true;
        public int intervaloSyncDigitaisMinutos = 30;
        public bool backupDigitais = true;
        // A cópia de segurança lê todas as digitais e ocupa o leitor: só nesse horário (teste de 19/11/2026: de dia
        // ela deixava a catraca 15-20 s sem responder ao dedo).
        public int horaInicioManutencao = 23;
        public int horaFimManutencao = 5;

        public string pastaDados = "dados";

        public static Config Carregar(string caminho)
        {
            if (!File.Exists(caminho))
                throw new FileNotFoundException("Arquivo de configuração não encontrado: " + caminho);
            var json = File.ReadAllText(caminho);
            var cfg = new JavaScriptSerializer().Deserialize<Config>(json);
            if (cfg.codigosSempreLiberados == null) cfg.codigosSempreLiberados = new List<string>();
            if (cfg.catracasInvertidas == null) cfg.catracasInvertidas = new List<int>();
            if (cfg.comandoLiberar == null) cfg.comandoLiberar = new Dictionary<string, string>();
            if (cfg.inners == null || cfg.inners.Count == 0) cfg.inners = new List<int> { cfg.numeroInner };
            foreach (var n in cfg.inners)
                if (n < 1 || n > 99) throw new Exception("Número de catraca inválido em \"inners\": " + n);
            if (!Path.IsPathRooted(cfg.pastaDados))
                cfg.pastaDados = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(caminho)), cfg.pastaDados);
            Directory.CreateDirectory(cfg.pastaDados);
            return cfg;
        }
    }
}
