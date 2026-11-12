// public/navigation/FiberNavigator.js
// Navegação seguindo o traçado de um cabo: lê o GPS do celular, prende a
// posição na fibra e mostra quanto falta, a próxima curva e se o técnico
// saiu do trajeto.
import { criarRota, projetarNaRota, proximaCurva, formatarDistancia } from './geometria-rota.js';

const LIMITE_FORA_ROTA_M = 30;     // distância da fibra a partir da qual avisa
const LIMITE_FORA_ROTA_MAX_M = 60; // com GPS ruim, tolera até aqui antes de avisar
const RAIO_CHEGADA_M = 15;
const ZOOM_NAVEGACAO = 18;

const MENSAGENS_ERRO_GPS = {
    1: 'Permissão de localização negada. Libere a localização para este site nas configurações do navegador.',
    2: 'Sinal de GPS indisponível. Verifique se a localização do celular está ligada.',
    3: 'O GPS está demorando a responder. Continuando a tentar…'
};

export class FiberNavigator {
    #map;
    #ui;
    #rota = null;
    #destinoNome = '';
    #watchId = null;
    #progresso = null;
    #seguir = true;
    #chegou = false;
    #camadas = null;
    #ouvintes = new Set();
    #marcadorPosicao = null;

    constructor(map) {
        this.#map = map;
        this.#ui = {
            painel: document.getElementById('painel-nav'),
            titulo: document.getElementById('nav-titulo'),
            destino: document.getElementById('nav-destino'),
            restante: document.getElementById('nav-restante'),
            curva: document.getElementById('nav-curva'),
            curvaRotulo: document.getElementById('nav-curva-rotulo'),
            status: document.getElementById('nav-status'),
            parar: document.getElementById('nav-parar'),
            recentralizar: document.getElementById('nav-recentralizar')
        };

        this.#ui.parar.addEventListener('click', () => this.parar());
        this.#ui.recentralizar.addEventListener('click', () => this.#definirSeguir(true));
    }

    get ativo() {
        return this.#rota !== null;
    }

    /** Recebe uma função chamada com true/false quando a navegação liga/desliga. */
    onMudanca(fn) {
        this.#ouvintes.add(fn);
        return () => this.#ouvintes.delete(fn);
    }

    /**
     * Começa a navegar pelos pontos dados, do primeiro ao último.
     * @param {{ pontos: number[][], nomeCabo: string, nomeDestino: string }} opcoes
     */
    iniciar({ pontos, nomeCabo, nomeDestino }) {
        this.parar();

        if (!('geolocation' in navigator)) {
            alert('Este navegador não tem acesso ao GPS.');
            return;
        }
        if (!window.isSecureContext) {
            alert('O celular só libera o GPS para sites em HTTPS. Abra o sistema pelo endereço https://.');
            return;
        }

        this.#rota = criarRota(pontos);
        this.#destinoNome = nomeDestino;
        this.#progresso = null;
        this.#chegou = false;

        this.#criarCamadas();
        this.#map.closePopup();
        this.#map.fitBounds(L.latLngBounds(pontos), { padding: [40, 40] });
        this.#map.on('dragstart', this.#aoArrastarMapa);

        this.#ui.titulo.textContent = nomeCabo;
        this.#ui.destino.textContent = `Destino: ${nomeDestino}`;
        this.#ui.restante.textContent = formatarDistancia(this.#rota.total);
        this.#ui.curva.textContent = '–';
        this.#ui.curvaRotulo.textContent = 'próxima curva';
        this.#mostrarStatus('Aguardando sinal do GPS…', 'aviso');
        this.#ui.painel.hidden = false;
        this.#definirSeguir(true);

        this.#watchId = navigator.geolocation.watchPosition(
            (pos) => this.#atualizar(pos),
            (erro) => this.#erroGps(erro),
            { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
        );

        this.#emitir();
    }

    parar() {
        if (this.#watchId !== null) {
            navigator.geolocation.clearWatch(this.#watchId);
            this.#watchId = null;
        }
        if (this.#camadas) {
            this.#map.removeLayer(this.#camadas.grupo);
            this.#camadas = null;
        }
        this.#map.off('dragstart', this.#aoArrastarMapa);
        this.#ui.painel.hidden = true;

        const estavaAtivo = this.#rota !== null;
        this.#rota = null;
        if (estavaAtivo) this.#emitir();
    }

    /** Centraliza o mapa na posição atual, sem iniciar navegação. */
    mostrarMinhaPosicao() {
        if (!('geolocation' in navigator) || !window.isSecureContext) {
            alert('O GPS só funciona em HTTPS e em navegadores com localização.');
            return;
        }
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                const latlng = [coords.latitude, coords.longitude];
                if (!this.#marcadorPosicao) {
                    this.#marcadorPosicao = L.circleMarker(latlng, {
                        radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1
                    }).addTo(this.#map);
                } else {
                    this.#marcadorPosicao.setLatLng(latlng);
                }
                this.#map.setView(latlng, Math.max(this.#map.getZoom(), 17));
            },
            (erro) => alert(MENSAGENS_ERRO_GPS[erro.code] ?? 'Não foi possível obter a localização.'),
            { enableHighAccuracy: true, timeout: 15000 }
        );
    }

    #criarCamadas() {
        const { pontos } = this.#rota;

        // Pane próprio acima dos ícones das caixas (markerPane = 600), para o
        // ponto do técnico não sumir atrás de uma CTO/CEO.
        if (!this.#map.getPane('navUsuario')) {
            this.#map.createPane('navUsuario').style.zIndex = 650;
        }

        const percorrida = L.polyline([], { color: '#7f8c8d', weight: 7, opacity: 0.7 });
        const restante = L.polyline(pontos, { color: '#1a73e8', weight: 8, opacity: 0.85 });
        const retorno = L.polyline([], { color: '#e74c3c', weight: 4, dashArray: '8, 8' });
        const precisao = L.circle(pontos[0], {
            radius: 0, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false
        });
        const usuario = L.circleMarker(pontos[0], {
            radius: 9, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false,
            pane: 'navUsuario'
        });
        const fim = L.circleMarker(pontos[pontos.length - 1], {
            radius: 10, color: '#1a73e8', weight: 4, fillColor: '#fff', fillOpacity: 1, interactive: false
        });

        // O usuário só aparece no mapa depois da primeira leitura do GPS.
        const grupo = L.layerGroup([percorrida, restante, retorno, fim]).addTo(this.#map);
        this.#camadas = { grupo, percorrida, restante, retorno, precisao, usuario, primeiraLeitura: true };
    }

    #atualizar({ coords }) {
        if (!this.#rota) return;
        const { latitude: lat, longitude: lng, accuracy } = coords;
        const rota = this.#rota;
        const c = this.#camadas;

        const proj = projetarNaRota(rota, lat, lng, this.#progresso);
        this.#progresso = proj.progresso;
        const restante = Math.max(0, rota.total - proj.progresso);
        const limite = Math.max(LIMITE_FORA_ROTA_M, Math.min(accuracy || 0, LIMITE_FORA_ROTA_MAX_M));
        const foraDaRota = proj.distancia > limite;

        // Mapa
        if (c.primeiraLeitura) {
            c.grupo.addLayer(c.precisao);
            c.grupo.addLayer(c.usuario);
            c.primeiraLeitura = false;
        }
        c.usuario.setLatLng([lat, lng]);
        c.precisao.setLatLng([lat, lng]).setRadius(accuracy || 0);
        c.percorrida.setLatLngs([...rota.pontos.slice(0, proj.segmento + 1), proj.latlng]);
        c.restante.setLatLngs([proj.latlng, ...rota.pontos.slice(proj.segmento + 1)]);
        c.retorno.setLatLngs(foraDaRota ? [[lat, lng], proj.latlng] : []);

        if (this.#seguir) {
            this.#map.setView([lat, lng], Math.max(this.#map.getZoom(), ZOOM_NAVEGACAO), { animate: true });
        }

        // Painel
        this.#ui.restante.textContent = formatarDistancia(restante);

        const curva = proximaCurva(rota, proj.progresso);
        if (curva) {
            this.#ui.curva.textContent = formatarDistancia(curva.distancia);
            this.#ui.curvaRotulo.textContent = `vire à ${curva.lado}`;
        } else {
            this.#ui.curva.textContent = '–';
            this.#ui.curvaRotulo.textContent = 'segue reto até o fim';
        }

        if (foraDaRota) {
            const texto = proj.progresso === 0
                ? `Você está a ${formatarDistancia(proj.distancia)} do início do cabo. Siga a linha vermelha.`
                : `Fora do trajeto da fibra (${formatarDistancia(proj.distancia)}). Siga a linha vermelha.`;
            this.#mostrarStatus(texto, 'erro');
        } else if (restante <= RAIO_CHEGADA_M) {
            if (!this.#chegou) {
                this.#chegou = true;
                navigator.vibrate?.([200, 100, 200]);
            }
            this.#mostrarStatus(`Você chegou em ${this.#destinoNome}.`, 'ok');
        } else {
            this.#mostrarStatus(`No trajeto da fibra · GPS ±${Math.round(accuracy || 0)} m`, 'ok');
        }
    }

    #erroGps(erro) {
        this.#mostrarStatus(MENSAGENS_ERRO_GPS[erro.code] ?? 'Erro ao ler o GPS.', erro.code === 3 ? 'aviso' : 'erro');
    }

    #mostrarStatus(texto, tipo) {
        this.#ui.status.textContent = texto;
        this.#ui.status.dataset.tipo = tipo;
    }

    #aoArrastarMapa = () => {
        this.#definirSeguir(false);
    };

    #definirSeguir(seguir) {
        this.#seguir = seguir;
        this.#ui.recentralizar.hidden = seguir;
        if (seguir && this.#camadas && !this.#camadas.primeiraLeitura) {
            this.#map.setView(this.#camadas.usuario.getLatLng(), Math.max(this.#map.getZoom(), ZOOM_NAVEGACAO));
        }
    }

    #emitir() {
        for (const fn of this.#ouvintes) fn(this.ativo);
    }
}
