// public/domain/NetworkGraph.js
export class NetworkGraph {
    constructor() {
        this.adj = new Map();         // Porta origem -> Set de portas vizinhas
        this.edgeInfo = new Map();    // Aresta -> { tipo, perdaDb }
    }

    #key(a, b) {
        return a < b ? `${a}|${b}` : `${b}|${a}`;
    }

    connect(a, b, tipo, perdaDb = 0) {
        if (!this.adj.has(a)) this.adj.set(a, new Set());
        if (!this.adj.has(b)) this.adj.set(b, new Set());
        
        this.adj.get(a).add(b);
        this.adj.get(b).add(a);
        
        this.edgeInfo.set(this.#key(a, b), { tipo, perdaDb });
    }

    // Rastreia o caminho óptico da OLT até o destino (ex: cliente)
    trace(origem, parar = (p) => p.startsWith('cli:')) {
        const visitado = new Set([origem]);
        const caminhos = [];

        const dfs = (porta, trilha, perdaAcum) => {
            if (parar(porta)) {
                caminhos.push({ trilha, perdaDb: perdaAcum });
                return;
            }

            for (const prox of this.adj.get(porta) ?? []) {
                if (visitado.has(prox)) continue;
                visitado.add(prox);

                const info = this.edgeInfo.get(this.#key(porta, prox)) || { perdaDb: 0 };

                dfs(prox, [...trilha, { de: porta, para: prox, info }], perdaAcum + info.perdaDb);

                visitado.delete(prox);
            }
        };

        dfs(origem, [], 0);
        return caminhos;
    }
}