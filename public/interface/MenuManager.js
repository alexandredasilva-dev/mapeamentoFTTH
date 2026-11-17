export class MenuManager {
    constructor(onSalvarCaixa, onSalvarFibra) {
        this.modoAtivo = 'NAVEGACAO'; // NAVEGACAO | CAIXAS | FIBRAS
        this.onSalvarCaixa = onSalvarCaixa;
        this.onSalvarFibra = onSalvarFibra;

        // Elementos da UI
        this.btnCaixas = document.getElementById('btn-caixas');
        this.btnFibras = document.getElementById('btn-fibras');
        this.statusModo = document.getElementById('status-modo');

        // Modais de Caixa
        this.modalCaixa = document.getElementById('modal-caixa');
        this.tipoCaixaSelect = document.getElementById('tipo-caixa');
        this.camposCto = document.getElementById('campos-cto');
        this.camposCeo = document.getElementById('campos-ceo');
        this.inputLat = document.getElementById('caixa-lat');
        this.inputLng = document.getElementById('caixa-lng');
        this.inputNome = document.getElementById('nome-caixa');
        this.inputPortas = document.getElementById('portas-atendimento');
        this.inputFusoes = document.getElementById('qtd-fusoes');
        this.btnSalvarCaixa = document.getElementById('btn-salvar');
        this.btnCancelarCaixa = document.getElementById('btn-cancelar');

        // Modais de Fibra
        this.modalFibra = document.getElementById('modal-fibra');
        this.inputIdentificacaoCabo = document.getElementById('identificacao-cabo');
        this.inputCapacidadeFo = document.getElementById('capacidade-fo');
        this.inputSobraA = document.getElementById('sobra-ponto-a');
        this.inputSobraB = document.getElementById('sobra-ponto-b');
        this.btnSalvarFibra = document.getElementById('btn-salvar-fibra');
        this.btnCancelarFibra = document.getElementById('btn-cancelar-fibra');

        this.ouvintesModo = new Set();
        this.initEvents();
    }

    initEvents() {
        this.btnCaixas.addEventListener('click', () => this.alternarModo('CAIXAS'));
        this.btnFibras.addEventListener('click', () => this.alternarModo('FIBRAS'));

        this.tipoCaixaSelect.addEventListener('change', (e) => {
            if (e.target.value === 'CTO') {
                this.camposCto.style.display = 'block';
                this.camposCeo.style.display = 'none';
            } else {
                this.camposCto.style.display = 'none';
                this.camposCeo.style.display = 'block';
            }
        });

        this.btnSalvarCaixa.addEventListener('click', () => {
            const nome = this.inputNome.value.trim();
            if (!nome) {
                alert('Insira a identificação da caixa.');
                return;
            }

            if (this.onSalvarCaixa) {
                this.onSalvarCaixa({
                    tipo: this.tipoCaixaSelect.value,
                    nome: nome,
                    lat: parseFloat(this.inputLat.value),
                    lng: parseFloat(this.inputLng.value),
                    portasAtendimento: parseInt(this.inputPortas.value) || 16,
                    qtdFusoes: parseInt(this.inputFusoes.value) || 48
                });
            }

            this.fecharModais();
            this.limparModo();
        });

        this.btnCancelarCaixa.addEventListener('click', () => {
            this.fecharModais();
            this.limparModo();
        });

        this.btnSalvarFibra.addEventListener('click', () => {
            const nomeCabo = this.inputIdentificacaoCabo.value.trim();
            if (!nomeCabo) {
                alert('Insira a identificação do cabo.');
                return;
            }

            if (this.onSalvarFibra) {
                this.onSalvarFibra({
                    nome: nomeCabo,
                    capacidadeFo: parseInt(this.inputCapacidadeFo.value) || 12,
                    sobraA: parseFloat(this.inputSobraA.value) || 0,
                    sobraB: parseFloat(this.inputSobraB.value) || 0
                });
            }

            this.fecharModais();
        });

        this.btnCancelarFibra.addEventListener('click', () => {
            this.fecharModais();
        });
    }

    alternarModo(novoModo) {
        if (this.modoAtivo === novoModo) {
            this.limparModo();
            return;
        }
        this.modoAtivo = novoModo;
        this.atualizarUI();
    }

    limparModo() {
        this.modoAtivo = 'NAVEGACAO';
        this.atualizarUI();
    }

    /** Chamado sempre que o modo muda (NAVEGACAO | CAIXAS | FIBRAS). */
    aoMudarModo(fn) {
        this.ouvintesModo.add(fn);
    }

    /** Texto de instrução no lugar do nome do modo. */
    mostrarInstrucao(texto) {
        this.statusModo.innerText = texto;
    }

    atualizarUI() {
        this.btnCaixas.classList.remove('ativo');
        this.btnFibras.classList.remove('ativo');
        this.statusModo.dataset.modo = this.modoAtivo;

        if (this.modoAtivo === 'CAIXAS') {
            this.btnCaixas.classList.add('ativo');
            this.statusModo.innerText = 'Toque no mapa onde fica a caixa';
        } else if (this.modoAtivo === 'FIBRAS') {
            this.btnFibras.classList.add('ativo');
            this.statusModo.innerText = 'Toque na caixa de origem do cabo';
        } else {
            this.statusModo.innerText = 'Modo: Navegação';
        }
        this.ouvintesModo.forEach((fn) => fn(this.modoAtivo));
    }

    abrirModalCaixa(lat, lng) {
        if (this.modoAtivo !== 'CAIXAS') return;
        this.inputLat.value = lat;
        this.inputLng.value = lng;
        this.inputNome.value = '';
        this.modalCaixa.style.display = 'block';
    }

    abrirModalFibra() {
        this.inputIdentificacaoCabo.value = `Cabo-${Math.floor(Math.random() * 900 + 100)}`;
        this.modalFibra.style.display = 'block';
    }

    fecharModais() {
        this.modalCaixa.style.display = 'none';
        this.modalFibra.style.display = 'none';
    }
}