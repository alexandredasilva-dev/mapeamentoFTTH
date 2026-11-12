import { Caixa } from './Caixa.js';

export class CTO extends Caixa {
    constructor(id, nome, coords, capacidadePortas) {
        super(id, nome, coords, 'CTO');
        this.capacidadePortas = capacidadePortas;
    }

    obterElementoPopup() {
        const container = document.createElement('div');
        const tipoSplitter = this.capacidadePortas > 8 ? '1:16' : '1:8';
        const perdaSplitter = tipoSplitter === '1:16' ? 13.5 : 10.5;

        container.innerHTML = `
            <b>${this.nome}</b><br>
            Tipo: ${this.tipo}<br>
            Portas: <b>${this.capacidadePortas} portas</b><br>
            Splitter (${tipoSplitter}): <b>-${perdaSplitter} dB</b>
        `;
        return container;
    }
}