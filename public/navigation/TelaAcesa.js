// public/navigation/TelaAcesa.js
// Mantém a tela do celular acesa durante a navegação (Screen Wake Lock).

export class TelaAcesa {
    #trava = null;
    #desejada = false;

    constructor() {
        // O navegador solta a trava quando a aba sai da tela; pega de volta.
        document.addEventListener('visibilitychange', () => {
            if (this.#desejada && document.visibilityState === 'visible') this.#pedir();
        });
    }

    get suportada() {
        return 'wakeLock' in navigator;
    }

    async ligar() {
        this.#desejada = true;
        await this.#pedir();
    }

    async desligar() {
        this.#desejada = false;
        const trava = this.#trava;
        this.#trava = null;
        await trava?.release().catch(() => {});
    }

    async #pedir() {
        if (!this.suportada || this.#trava) return;
        try {
            this.#trava = await navigator.wakeLock.request('screen');
            this.#trava.addEventListener('release', () => {
                this.#trava = null;
            });
        } catch (erro) {
            // Bateria fraca ou economia de energia podem negar: segue sem.
            console.warn('Não foi possível manter a tela acesa:', erro.message);
        }
    }
}
