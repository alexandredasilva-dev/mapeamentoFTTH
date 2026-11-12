// public/navigation/Bussola.js
// Lê para onde o celular está apontado (graus a partir do norte).

export class Bussola {
    #ouvinte = null;
    #evento = null;

    /**
     * No iPhone a bússola precisa de permissão, pedida dentro de um toque.
     * Chame no clique que inicia a navegação, antes de qualquer await.
     */
    static pedirPermissao() {
        const pedir = window.DeviceOrientationEvent?.requestPermission;
        if (typeof pedir !== 'function') return Promise.resolve(true);
        return pedir.call(DeviceOrientationEvent)
            .then((estado) => estado === 'granted')
            .catch(() => false);
    }

    ligar(aoMudar) {
        this.desligar();
        this.#evento = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
        this.#ouvinte = (e) => {
            const rumo = Bussola.#lerRumo(e);
            if (rumo !== null) aoMudar(rumo);
        };
        window.addEventListener(this.#evento, this.#ouvinte);
    }

    desligar() {
        if (this.#ouvinte) window.removeEventListener(this.#evento, this.#ouvinte);
        this.#ouvinte = null;
    }

    static #lerRumo(e) {
        const anguloTela = screen.orientation?.angle ?? window.orientation ?? 0;
        let rumo = null;
        if (typeof e.webkitCompassHeading === 'number') {
            rumo = e.webkitCompassHeading; // iPhone: já vem como rumo
        } else if (e.absolute && typeof e.alpha === 'number') {
            rumo = 360 - e.alpha; // Android: alpha gira no sentido anti-horário
        }
        if (rumo === null) return null;
        return (((rumo + anguloTela) % 360) + 360) % 360;
    }
}
