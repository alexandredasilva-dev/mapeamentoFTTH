// public/map/leaflet-renderer.js

// Símbolos desenhados numa grade de 24x24, em traço branco.
const ESTILOS_CAIXA = {
    // CTO: uma fibra entra e se divide para os clientes (splitter).
    CTO: {
        cor: '#1e293b',
        classe: 'cto-marker',
        simbolo: `
            <path d="M3 12h6"/>
            <path d="M9 12l9-6.5M9 12h9M9 12l9 6.5"/>
            <circle cx="9" cy="12" r="1.6" fill="#fff" stroke="none"/>
            <circle cx="19.5" cy="5.5" r="1.6" fill="#fff" stroke="none"/>
            <circle cx="19.5" cy="12" r="1.6" fill="#fff" stroke="none"/>
            <circle cx="19.5" cy="18.5" r="1.6" fill="#fff" stroke="none"/>`
    },
    // CEO: duas pontas de cabo emendadas dentro de um protetor.
    CEO: {
        cor: '#ea580c',
        classe: 'ceo-marker',
        simbolo: `
            <path d="M2.5 12h5M16.5 12h5"/>
            <rect x="7.5" y="8" width="9" height="8" rx="2.5"/>
            <path d="M10.5 12h3"/>`
    }
};

export class LeafletRenderer {
    constructor(map, { criarPopup, podeAbrirPopup = () => true }) {
        this.map = map;
        this.criarPopup = criarPopup;
        // Nos modos de edição (adicionar caixa, traçar fibra) o toque numa
        // caixa ou cabo é uma ação, não um pedido para ver detalhes.
        this.podeAbrirPopup = podeAbrirPopup;
        // Grupo de camadas padrão do Leaflet (nativo e seguro, sem plugins)
        this.cluster = L.layerGroup().addTo(map);
        
        this.layers = {
            nos: new Map(),
            cabos: new Map()
        };

        this._onFeatureClickListeners = [];
    }

    onFeatureClick(callback) {
        this._onFeatureClickListeners.push(callback);
    }

    /**
     * Ícone em formato de pino, com a cor e o símbolo do tipo da caixa.
     * A ponta do pino marca o ponto exato da caixa no mapa.
     */
    _criarIconePersonalizado(tipo) {
        const estilo = ESTILOS_CAIXA[tipo] ?? ESTILOS_CAIXA.CEO;
        return L.divIcon({
            className: `ftth-marker ${estilo.classe}`,
            html: `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 52" width="40" height="52" aria-hidden="true">
                    <ellipse cx="20" cy="49" rx="7" ry="2.5" fill="rgba(0,0,0,0.25)"/>
                    <path d="M20 48 C20 48 36 31 36 19 A16 16 0 1 0 4 19 C4 31 20 48 20 48 Z"
                          fill="${estilo.cor}" stroke="#fff" stroke-width="2.5"/>
                    <circle cx="20" cy="19" r="11" fill="rgba(255,255,255,0.16)"/>
                    <g transform="translate(9 8) scale(0.9167)" fill="none" stroke="#fff"
                       stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        ${estilo.simbolo}
                    </g>
                </svg>`,
            iconSize: [40, 52],
            iconAnchor: [20, 48],
            popupAnchor: [0, -44]
        });
    }

    upsert(col, ent) {
        if (col === 'nos') {
            this._upsertNo(ent);
        } else if (col === 'cabos') {
            this._upsertCabo(ent);
        }
    }

    _upsertNo(ent) {
        const id = ent.id;
        if (this.layers.nos.has(id)) {
            const camadaAntiga = this.layers.nos.get(id);
            this.cluster.removeLayer(camadaAntiga);
            this.layers.nos.delete(id);
        }

        const coords = ent.coords;
        if (!coords || coords.length !== 2) return;

        // Cria o ícone realista baseado no tipo
        const icone = this._criarIconePersonalizado(ent.tipo);
        const marker = L.marker(coords, { icon: icone });

        if (this.criarPopup) {
            marker.bindPopup(this.criarPopup('nos', ent));
            // Quem decide abrir o popup é o clique abaixo, não o Leaflet.
            marker.off('click', marker._openPopup);
        }

        marker.on('click', () => {
            const podeAbrir = this.podeAbrirPopup('nos', ent);
            this._onFeatureClickListeners.forEach(fn => fn({ col: 'nos', id, ent }));
            if (podeAbrir && marker.getPopup()) marker.openPopup();
        });

        this.cluster.addLayer(marker);
        this.layers.nos.set(id, marker);
    }

    _upsertCabo(ent) {
        const id = ent.id;
        if (this.layers.cabos.has(id)) {
            const linhaAntiga = this.layers.cabos.get(id);
            this.map.removeLayer(linhaAntiga);
            this.layers.cabos.delete(id);
        }

        const rota = ent.rota;
        if (!Array.isArray(rota) || rota.length < 2) return;

        // Estilização reativa do cabo (múltiplas FO)
        let corCabo = '#e67e22';
        let espessura = 4;
        let tracejado = false;
        const cap = ent.capacidadeFo || 12;

        if (cap <= 2) {
            corCabo = '#2ecc71'; // Verde Drop
            espessura = 3;
            tracejado = true;
        } else if (cap <= 12) {
            corCabo = '#e67e22'; // Laranja Distribuição
            espessura = 4;
        } else if (cap === 24) {
            corCabo = '#9b59b6'; // Roxo Tronco Secundário
            espessura = 5;
        } else {
            corCabo = '#e74c3c'; // Vermelho Tronco Principal
            espessura = 6;
        }

        const polyline = L.polyline(rota, {
            color: corCabo,
            weight: espessura,
            opacity: 0.9,
            dashArray: tracejado ? '6, 8' : null
        }).addTo(this.map);

        if (this.criarPopup) {
            polyline.bindPopup(this.criarPopup('cabos', ent));
            polyline.off('click', polyline._openPopup);
            polyline.on('click', (e) => {
                if (this.podeAbrirPopup('cabos', ent)) polyline.openPopup(e.latlng);
            });
        }

        this.layers.cabos.set(id, polyline);
    }

    remover(col, id) {
        if (col === 'nos' && this.layers.nos.has(id)) {
            const layer = this.layers.nos.get(id);
            this.cluster.removeLayer(layer);
            this.layers.nos.delete(id);
        } else if (col === 'cabos' && this.layers.cabos.has(id)) {
            const layer = this.layers.cabos.get(id);
            this.map.removeLayer(layer);
            this.layers.cabos.delete(id);
        }
    }
}

export function conectarStoreAoRenderer(store, renderer) {
    // Compatível com o método correto do store para listar os elementos existentes (all ou getNos)
    const nosIniciais = typeof store.all === 'function' ? store.all('nos') : (store.getNos ? store.getNos() : []);
    for (const ent of nosIniciais) {
        renderer.upsert('nos', ent);
    }

    const cabosIniciais = typeof store.all === 'function' ? store.all('cabos') : (store.getCabos ? store.getCabos() : []);
    for (const ent of cabosIniciais) {
        renderer.upsert('cabos', ent);
    }

    // Subscrição reativa para atualizações em tempo real
    if (typeof store.subscribe === 'function') {
        store.subscribe((mutacao) => {
            const { col, op, id, ent } = mutacao;
            if (op === 'remove') {
                renderer.remover(col, id);
            } else {
                renderer.upsert(col, ent);
            }
        });
    }
}