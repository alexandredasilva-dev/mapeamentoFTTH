// public/map/leaflet-renderer.js

export class LeafletRenderer {
    constructor(map, { criarPopup }) {
        this.map = map;
        this.criarPopup = criarPopup;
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
     * Cria ícones SVG realistas baseados nas imagens de referência
     * para CTO (Preta, retangular) e CEO (Laranja, cilíndrica).
     */
    _criarIconePersonalizado(tipo) {
        let svgContent = '';
        let className = 'ftth-marker';

        if (tipo === 'CTO') {
            // CTO Realista (Preta, Retangular) - Baseada na image_9.png
            // Simula o formato tridimensional, nervuras e dobradiças
            svgContent = `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 50" width="34" height="42">
                    <!-- Sombra projetada -->
                    <rect x="3" y="5" width="34" height="40" rx="4" fill="rgba(0,0,0,0.3)" filter="blur(2px)"/>
                    
                    <!-- Corpo da Caixa (Preto Fosco) -->
                    <rect x="2" y="2" width="36" height="46" rx="3" fill="#111111" stroke="#333333" stroke-width="1.5"/>
                    
                    <!-- Nervuras de proteção superiores (cinza escuro) -->
                    <rect x="6" y="6" width="28" height="4" rx="1" fill="#333333"/>
                    <rect x="6" y="14" width="28" height="4" rx="1" fill="#333333"/>
                    
                    <!-- Dobradiças/Fechos na lateral (simulando a image_9.png) -->
                    <rect x="36" y="10" width="4" height="6" rx="1" fill="#444444"/>
                    <rect x="36" y="22" width="4" height="6" rx="1" fill="#444444"/>
                    
                    <!-- Detalhe interno simulando as portas (cinza muito escuro) -->
                    <rect x="8" y="26" width="24" height="16" rx="2" fill="#0a0a0a" stroke="#222222" stroke-width="1"/>
                    <line x1="8" y1="34" x2="32" y2="34" stroke="#222222" stroke-width="1"/>
                </svg>
            `;
            className += ' cto-marker';
        } else {
            // CEO/Célula Realista (Laranja, Cilíndrica) - Baseada na image_10.png
            // Simula o formato circular, nervuras e entradas de cabo inferiores
            svgContent = `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 50" width="34" height="42">
                    <!-- Sombra projetada -->
                    <ellipse cx="20" cy="45" rx="18" ry="4" fill="rgba(0,0,0,0.3)" filter="blur(2px)"/>
                    
                    <!-- Cúpula Cilíndrica (Laranja Industrial) -->
                    <path d="M6 10 C6 2 34 2 34 10 L34 38 C34 46 6 46 6 38 Z" fill="#e67e22" stroke="#d35400" stroke-width="1.5"/>
                    
                    <!-- Nervuras horizontais (Laranja mais escuro) -->
                    <ellipse cx="20" cy="18" rx="14" ry="2" fill="none" stroke="#d35400" stroke-width="1"/>
                    <ellipse cx="20" cy="26" rx="14" ry="2" fill="none" stroke="#d35400" stroke-width="1"/>
                    <ellipse cx="20" cy="34" rx="14" ry="2" fill="none" stroke="#d35400" stroke-width="1"/>
                    
                    <!-- Base e Entrada de Cabos (Cinza industrial escuro) -->
                    <path d="M6 38 C6 46 34 46 34 38 L34 48 L6 48 Z" fill="#2c3e50" stroke="#1c2833" stroke-width="1.5"/>
                    <rect x="12" y="42" width="6" height="6" rx="1" fill="#1c2833"/>
                    <rect x="22" y="42" width="6" height="6" rx="1" fill="#1c2833"/>
                </svg>
            `;
            className += ' ceo-marker';
        }

        return L.divIcon({
            className: className,
            html: `
                <div style="
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    transform: translate(-17px, -21px); /* Centralizar */
                ">
                    ${svgContent}
                </div>
            `,
            iconSize: [34, 42],
            iconAnchor: [17, 21], // Base inferior centralizada
            popupAnchor: [0, -21]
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
        }

        marker.on('click', () => {
            this._onFeatureClickListeners.forEach(fn => fn({ col: 'nos', id, ent }));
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