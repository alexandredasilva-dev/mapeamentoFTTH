// public/domain/attenuation-engine.js

export class AttenuationEngine {
    constructor() {
        // Coeficientes padrão de atenuação da fibra ótica (dB por quilómetro)
        this.coeficientesFibra = {
            1310: 0.35, // dB/km para 1310nm
            1550: 0.25  // dB/km para 1550nm
        };

        // Perdas típicas por componentes (dB)
        this.perdasPadrao = {
            fusao: 0.1,        // por fusão na CEO
            conector: 0.2,     // por conector/holder
            splitter8: 10.5,   // divisor 1:8 na CTO
            splitter16: 13.5   // divisor 1:16 na CTO
        };
    }

    /**
     * Calcula a atenuação linear do cabo com base no comprimento em metros e comprimento de onda.
     * @param {number} comprimentoMetros - Distância real do cabo em metros.
     * @param {number} wavelength - Comprimento de onda (1310 ou 1550).
     */
    calcularAtenuacaoCabo(comprimentoMetros, wavelength = 1310) {
        const km = comprimentoMetros / 1000;
        const coef = this.coeficientesFibra[wavelength] || this.coeficientesFibra[1310];
        return parseFloat((km * coef).toFixed(2));
    }

    /**
     * Estima a atenuação total de uma rota ótica ponto a ponto.
     * @param {Array} caminhoCabos - Lista de objetos de cabos com suas distâncias.
     * @param {Object} configuracaoRede - Opções adicionais (número de fusões, splitters).
     */
    calcularOrcamentoPotencia(caminhoCabos = [], { wavelength = 1310, numFusoes = 0, tipoSplitter = null, potenciaTransmissorDbm = 3.0 } = {}) {
        let perdasTotaisCabo = 0;

        for (const cabo of caminhoCabos) {
            const metros = cabo.comprimento || 0;
            perdasTotaisCabo += this.calcularAtenuacaoCabo(metros, wavelength);
        }

        const perdasFusoes = numFusoes * this.perdasPadrao.fusao;
        
        let perdasSplitter = 0;
        if (tipoSplitter === '1:8') perdasSplitter = this.perdasPadrao.splitter8;
        if (tipoSplitter === '1:16') perdasSplitter = this.perdasPadrao.splitter16;

        const perdaTotal = parseFloat((perdasTotaisCabo + perdasFusoes + perdasSplitter).toFixed(2));
        const potenciaRecebidaEstimada = parseFloat((potenciaTransmissorDbm - perdaTotal).toFixed(2));

        return {
            perdaTotalDb: perdaTotal,
            perdasCaboDb: perdasTotaisCabo,
            perdasFusoesDb: perdasFusoes,
            perdasSplitterDb: perdasSplitter,
            potenciaEstimadaDbm: potenciaRecebidaEstimada,
            statusSinal: potenciaRecebidaEstimada >= -27.0 ? 'Ótimo / Aceitável' : 'Atenuação Crítica ( abaixo de -27dBm )'
        };
    }
}