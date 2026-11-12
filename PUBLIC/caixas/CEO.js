import { Caixa } from './Caixa.js';

export class CEO extends Caixa {
    constructor(id, nome, coords, quantidadeFusoes) {
        super(id, nome, coords, 'CEO');
        this.quantidadeFusoes = quantidadeFusoes;
    }

    obterElementoPopup() {
        const container = document.createElement('div');
        const perdaFusao = (this.quantidadeFusoes * 0.1).toFixed(1);

        container.innerHTML = `
            <b>${this.nome}</b><br>
            Tipo: ${this.tipo}<br>
            Capacidade: <b>${this.quantidadeFusoes} fusões</b><br>
            Atenuação (Fusões): <b>-${perdaFusao} dB</b>
        `;
        return container;
    }
}