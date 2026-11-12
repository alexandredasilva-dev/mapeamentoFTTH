// public/interface/TelaAcesso.js
// Tela que cobre o mapa enquanto não há um usuário liberado.

const MENSAGENS = {
    carregando: { titulo: 'Mapeador FTTH', texto: 'Carregando…', botao: false },
    entrar: {
        titulo: 'Mapeador FTTH',
        texto: 'Entre com a sua conta Google para ver e editar a rede.',
        botao: true
    },
    negado: {
        titulo: 'Acesso ainda não liberado',
        texto: 'Peça ao administrador para liberar o e-mail abaixo e depois toque em "Tentar de novo".',
        botao: false
    },
    erro: { titulo: 'Não foi possível entrar', texto: '', botao: true }
};

export class TelaAcesso {
    #el;

    constructor({ aoEntrar, aoTentarDeNovo, aoTrocarConta }) {
        this.#el = {
            tela: document.getElementById('tela-acesso'),
            titulo: document.getElementById('acesso-titulo'),
            texto: document.getElementById('acesso-texto'),
            email: document.getElementById('acesso-email'),
            entrar: document.getElementById('acesso-entrar'),
            tentar: document.getElementById('acesso-tentar'),
            trocar: document.getElementById('acesso-trocar')
        };
        this.#el.entrar.addEventListener('click', aoEntrar);
        this.#el.tentar.addEventListener('click', aoTentarDeNovo);
        this.#el.trocar.addEventListener('click', aoTrocarConta);
    }

    /** estado: 'carregando' | 'entrar' | 'negado' | 'erro' */
    mostrar(estado, { email = '', detalhe = '' } = {}) {
        const m = MENSAGENS[estado];
        const { tela, titulo, texto, entrar, tentar, trocar } = this.#el;
        tela.hidden = false;
        tela.dataset.estado = estado;
        titulo.textContent = m.titulo;
        texto.textContent = detalhe || m.texto;
        this.#el.email.textContent = email;
        this.#el.email.hidden = !email;
        entrar.hidden = !m.botao;
        tentar.hidden = estado !== 'negado';
        trocar.hidden = estado !== 'negado';
    }

    esconder() {
        this.#el.tela.hidden = true;
    }
}
