// public/interface/BuscaEndereco.js
// Busca de rua/endereço pelo Nominatim (OpenStreetMap), o mesmo mapa do app.
// Regras de uso do Nominatim: no máximo 1 busca por segundo e nada de busca
// a cada letra digitada — por isso a busca só dispara no botão/Enter.

const URL_NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const INTERVALO_MINIMO_MS = 1100;
const TEMPO_MARCADOR_MS = 120000;

export class BuscaEndereco {
    #map;
    #el;
    #aoAdicionarCaixa;
    #ultimaBusca = 0;
    #controle = null;
    #marcador = null;
    #timerMarcador = null;

    /**
     * @param {L.Map} map
     * @param {{ aoAdicionarCaixa: (lat: number, lng: number) => void }} opcoes
     */
    constructor(map, { aoAdicionarCaixa }) {
        this.#map = map;
        this.#aoAdicionarCaixa = aoAdicionarCaixa;
        const $ = (id) => document.getElementById(id);
        this.#el = {
            painel: $('painel-busca'),
            form: $('form-busca'),
            campo: $('campo-busca'),
            fechar: $('fechar-busca'),
            status: $('status-busca'),
            lista: $('resultados-busca'),
            abrir: $('btn-busca')
        };

        this.#el.abrir.addEventListener('click', () => this.alternar());
        this.#el.fechar.addEventListener('click', () => this.fechar());
        this.#el.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.#buscar(this.#el.campo.value);
        });
    }

    get aberta() {
        return !this.#el.painel.hidden;
    }

    alternar() {
        if (this.aberta) this.fechar(); else this.abrir();
    }

    abrir() {
        this.#el.painel.hidden = false;
        this.#el.abrir.classList.add('ativo');
        this.#map.closePopup();
        this.#el.campo.focus();
        this.#el.campo.select();
    }

    fechar() {
        this.#el.painel.hidden = true;
        this.#el.abrir.classList.remove('ativo');
        this.#controle?.abort();
        this.#el.campo.blur();
    }

    async #buscar(texto) {
        const termo = texto.trim();
        if (termo.length < 3) {
            this.#mostrarStatus('Digite pelo menos 3 letras.');
            return;
        }

        // Respeita o limite de 1 busca por segundo do Nominatim.
        const espera = this.#ultimaBusca + INTERVALO_MINIMO_MS - Date.now();
        if (espera > 0) await new Promise((r) => setTimeout(r, espera));
        this.#ultimaBusca = Date.now();

        this.#controle?.abort();
        this.#controle = new AbortController();
        this.#mostrarStatus('Buscando…');
        this.#el.lista.replaceChildren();

        // Dá preferência ao que está perto da área visível, sem excluir o resto.
        const b = this.#map.getBounds().pad(2);
        const parametros = new URLSearchParams({
            q: termo,
            format: 'jsonv2',
            countrycodes: 'br',
            limit: '6',
            'accept-language': 'pt-BR',
            viewbox: [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map((v) => v.toFixed(5)).join(','),
            bounded: '0'
        });

        let resultados;
        try {
            const resposta = await fetch(`${URL_NOMINATIM}?${parametros}`, {
                signal: this.#controle.signal,
                headers: { Accept: 'application/json' }
            });
            if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
            resultados = await resposta.json();
        } catch (erro) {
            if (erro.name === 'AbortError') return;
            console.warn('Busca de endereço falhou:', erro);
            this.#mostrarStatus(navigator.onLine
                ? 'Não foi possível buscar agora. Tente de novo em instantes.'
                : 'Sem internet: a busca de endereço precisa de sinal.');
            return;
        }

        if (!Array.isArray(resultados) || resultados.length === 0) {
            this.#mostrarStatus('Nada encontrado. Tente só o nome da rua e o bairro ou a cidade.');
            return;
        }
        this.#mostrarStatus('');
        this.#mostrarResultados(resultados);
    }

    #mostrarResultados(resultados) {
        // Uma rua longa vem em vários trechos com o mesmo nome: mostra um só.
        const vistos = new Set();
        const unicos = resultados.filter((r) => {
            const chave = String(r.display_name).split(', ').slice(0, 3).join(', ');
            if (vistos.has(chave)) return false;
            vistos.add(chave);
            return true;
        });
        const itens = unicos.map((r) => {
            const [titulo, ...resto] = String(r.display_name).split(', ');
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'resultado-busca';
            const t = document.createElement('strong');
            t.textContent = titulo;
            const d = document.createElement('span');
            d.textContent = resto.slice(0, 4).join(', ');
            botao.append(t, d);
            botao.addEventListener('click', () => this.#irPara(r, titulo));
            const li = document.createElement('li');
            li.appendChild(botao);
            return li;
        });
        this.#el.lista.replaceChildren(...itens);
    }

    #irPara(resultado, titulo) {
        const lat = Number(resultado.lat);
        const lng = Number(resultado.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        this.fechar();
        this.#map.setView([lat, lng], 18);
        this.#mostrarMarcador(lat, lng, titulo);
    }

    #mostrarMarcador(lat, lng, titulo) {
        this.#removerMarcador();

        const conteudo = document.createElement('div');
        conteudo.className = 'popup-busca';
        const nome = document.createElement('b');
        nome.textContent = titulo;
        const dica = document.createElement('div');
        dica.className = 'popup-busca-dica';
        dica.textContent = 'O ponto é aproximado. Para mais precisão, toque em Caixa e depois no lugar exato.';
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'btn';
        botao.textContent = '📦 Adicionar caixa aqui';
        botao.addEventListener('click', () => {
            this.#removerMarcador();
            this.#aoAdicionarCaixa(lat, lng);
        });
        conteudo.append(nome, dica, botao);

        this.#marcador = L.marker([lat, lng], {
            icon: L.divIcon({
                className: 'marcador-busca',
                html: '<div class="marcador-busca-ponto"></div>',
                iconSize: [22, 22],
                iconAnchor: [11, 11]
            }),
            zIndexOffset: 1500
        }).addTo(this.#map);
        this.#marcador.bindPopup(conteudo).openPopup();

        // O marcador é só uma referência: some sozinho depois de um tempo.
        this.#timerMarcador = setTimeout(() => this.#removerMarcador(), TEMPO_MARCADOR_MS);
    }

    #removerMarcador() {
        clearTimeout(this.#timerMarcador);
        if (this.#marcador) {
            this.#map.removeLayer(this.#marcador);
            this.#marcador = null;
        }
    }

    #mostrarStatus(texto) {
        this.#el.status.textContent = texto;
        this.#el.status.hidden = !texto;
    }
}
