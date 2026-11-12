// public/navigation/VozNavegacao.js
// Instruções faladas usando a voz do próprio celular (sem internet).

const CHAVE_PREFERENCIA = 'mapeador.vozAtiva';

export class VozNavegacao {
    #ativa = true;
    #voz = null;

    constructor() {
        try {
            this.#ativa = localStorage.getItem(CHAVE_PREFERENCIA) !== 'false';
        } catch {
            this.#ativa = true;
        }
        if (this.disponivel) {
            this.#escolherVoz();
            speechSynthesis.addEventListener?.('voiceschanged', () => this.#escolherVoz());
        }
    }

    get disponivel() {
        return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
    }

    get ativa() {
        return this.#ativa && this.disponivel;
    }

    alternar() {
        this.#ativa = !this.#ativa;
        try {
            localStorage.setItem(CHAVE_PREFERENCIA, String(this.#ativa));
        } catch {
            // Sem armazenamento (aba anônima): a escolha vale só até recarregar.
        }
        if (!this.#ativa) this.calar();
        return this.#ativa;
    }

    /**
     * Fala o texto. `urgente` interrompe o que estiver sendo falado.
     * A primeira fala precisa acontecer dentro de um toque do usuário
     * (exigência do iPhone); iniciar a navegação já faz isso.
     */
    falar(texto, { urgente = false } = {}) {
        if (!this.ativa) return;
        if (urgente) speechSynthesis.cancel();
        const fala = new SpeechSynthesisUtterance(texto);
        fala.lang = 'pt-BR';
        if (this.#voz) fala.voice = this.#voz;
        fala.rate = 1.05;
        speechSynthesis.speak(fala);
    }

    calar() {
        if (this.disponivel) speechSynthesis.cancel();
    }

    #escolherVoz() {
        const vozes = speechSynthesis.getVoices();
        const idioma = (v) => v.lang.replace('_', '-').toLowerCase();
        this.#voz = vozes.find((v) => idioma(v) === 'pt-br')
            ?? vozes.find((v) => idioma(v).startsWith('pt'))
            ?? null;
    }
}
