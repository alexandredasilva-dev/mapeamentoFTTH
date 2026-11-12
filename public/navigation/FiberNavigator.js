// public/navigation/FiberNavigator.js
// Navegação seguindo o traçado de um cabo, no estilo dos apps de GPS:
// tela cheia, mapa girando com a direção, instruções por voz, tela acesa
// e atalho para o Google Maps quando o técnico está longe do cabo.
import {
    criarRota, projetarNaRota, proximaCurva, formatarDistancia,
    rumoDoTrecho, rumoEntre, diferencaGraus, descreverManobra, distanciaFalada
} from './geometria-rota.js';
import { VozNavegacao } from './VozNavegacao.js';
import { TelaAcesa } from './TelaAcesa.js';
import { Bussola } from './Bussola.js';

const LIMITE_FORA_ROTA_M = 30;     // distância da fibra a partir da qual avisa
const LIMITE_FORA_ROTA_MAX_M = 60; // com GPS ruim, tolera até aqui antes de avisar
const RAIO_CHEGADA_M = 15;
const ZOOM_NAVEGACAO = 18;
const AVISO_CURVA_LONGE_M = 60;    // "Em 50 metros, vire…"
const AVISO_CURVA_PERTO_M = 20;    // "Vire … agora"
const VELOCIDADE_A_PE_MS = 1.3;    // usada até o GPS medir a velocidade real
const GIRO_MINIMO_GRAUS = 5;       // evita o mapa tremendo com ruído do GPS
const VELOCIDADE_RUMO_GPS_MS = 1;  // abaixo disso o rumo do GPS não é confiável

const MENSAGENS_ERRO_GPS = {
    1: 'Permissão de localização negada. Libere a localização para este site nas configurações do navegador.',
    2: 'Sinal de GPS indisponível. Verifique se a localização do celular está ligada.',
    3: 'O GPS está demorando a responder. Continuando a tentar…'
};

const ICONE_SETA = `
    <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M24 6 L38 22 H29 V42 H19 V22 H10 Z" fill="currentColor"/>
    </svg>`;
const ICONE_CHEGADA = `
    <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M14 42 V8" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
        <path d="M16 9 H38 L33 16 L38 23 H16 Z" fill="currentColor"/>
    </svg>`;

export class FiberNavigator {
    #map;
    #ui;
    #voz = new VozNavegacao();
    #tela = new TelaAcesa();
    #bussola = new Bussola();

    #rota = null;
    #destinoNome = '';
    #watchId = null;
    #ouvintes = new Set();
    #marcadorPosicao = null;
    #camadas = null;

    // Estado da viagem
    #progresso = null;
    #ultimaPosicao = null;       // [lat, lng]
    #ultimaProjecao = null;
    #foraDaRota = false;
    #chegou = false;
    #avisosCurva = new Map();    // índice da curva -> 'longe' | 'perto'
    #velocidade = null;          // m/s, média suavizada
    #amostraProgresso = null;    // { progresso, tempo } para medir velocidade

    // Orientação do mapa
    #seguir = true;
    #modoDirecao = true;         // true: direção para cima; false: norte para cima
    #rumo = null;                // para onde o técnico vai (graus)
    #rumoBussola = null;
    #rotacaoSeta = 0;

    constructor(map) {
        this.#map = map;
        const $ = (id) => document.getElementById(id);
        this.#ui = {
            painel: $('painel-nav'),
            manobra: $('nav-manobra'),
            manobraIcone: $('nav-manobra-icone'),
            manobraDist: $('nav-manobra-dist'),
            manobraTexto: $('nav-manobra-texto'),
            restante: $('nav-restante'),
            destino: $('nav-destino'),
            tempo: $('nav-tempo'),
            status: $('nav-status'),
            irAoCabo: $('nav-ir-cabo'),
            voz: $('nav-voz'),
            orientacao: $('nav-orientacao'),
            recentralizar: $('nav-recentralizar'),
            parar: $('nav-parar')
        };

        this.#ui.parar.addEventListener('click', () => this.parar());
        this.#ui.recentralizar.addEventListener('click', () => this.#definirSeguir(true));
        this.#ui.voz.addEventListener('click', () => this.#alternarVoz());
        this.#ui.orientacao.addEventListener('click', () => this.#alternarOrientacao());
        this.#ui.irAoCabo.addEventListener('click', () => this.#abrirGoogleMaps());
        this.#atualizarBotaoVoz();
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
     * Deve ser chamado direto de um toque: bússola e voz do iPhone exigem isso.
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

        // Tudo que precisa do toque do usuário vem antes de qualquer await.
        Bussola.pedirPermissao().then((ok) => {
            if (ok && this.ativo) this.#bussola.ligar((rumo) => this.#aoMudarBussola(rumo));
        });
        this.#tela.ligar();

        this.#rota = criarRota(pontos);
        this.#destinoNome = nomeDestino;
        this.#progresso = null;
        this.#ultimaPosicao = null;
        this.#ultimaProjecao = null;
        this.#foraDaRota = false;
        this.#chegou = false;
        this.#avisosCurva.clear();
        this.#velocidade = null;
        this.#amostraProgresso = null;
        this.#rumo = rumoDoTrecho(this.#rota, 0);
        this.#rumoBussola = null;
        this.#rotacaoSeta = 0;

        this.#criarCamadas();
        this.#map.closePopup();
        document.body.classList.add('navegando');
        this.#map.invalidateSize();
        this.#map.fitBounds(L.latLngBounds(pontos), { padding: [60, 60] });
        this.#map.on('dragstart', this.#aoArrastarMapa);

        this.#ui.destino.textContent = `até ${nomeDestino} · ${nomeCabo}`;
        this.#ui.restante.textContent = formatarDistancia(this.#rota.total);
        this.#ui.tempo.textContent = this.#textoTempo(this.#rota.total);
        this.#ui.irAoCabo.hidden = true;
        this.#mostrarManobra({ tipo: 'aguardando', texto: 'Aguardando o GPS…', distancia: '' });
        this.#mostrarStatus('Procurando sinal do GPS…', 'aviso');
        this.#ui.painel.hidden = false;
        this.#ui.manobra.hidden = false;
        this.#definirSeguir(true);

        this.#voz.falar(`Navegação até ${nomeDestino}. ${distanciaFalada(this.#rota.total)} pelo trajeto da fibra.`);

        this.#watchId = navigator.geolocation.watchPosition(
            (pos) => this.#atualizar(pos),
            (erro) => this.#erroGps(erro),
            { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 }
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
        this.#bussola.desligar();
        this.#tela.desligar();
        this.#voz.calar();
        this.#ui.painel.hidden = true;
        this.#ui.manobra.hidden = true;

        const estavaAtivo = this.#rota !== null;
        this.#rota = null;
        if (estavaAtivo) {
            document.body.classList.remove('navegando');
            this.#girarMapa(0, true);
            this.#map.invalidateSize();
            this.#emitir();
        }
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

    // ------------------------------------------------------------------
    // Camadas do mapa

    #criarCamadas() {
        const { pontos } = this.#rota;
        const percorrida = L.polyline([], { color: '#94a3b8', weight: 7, opacity: 0.8 });
        const contorno = L.polyline(pontos, { color: '#0b4fb3', weight: 11, opacity: 0.9 });
        const restante = L.polyline(pontos, { color: '#1a73e8', weight: 7, opacity: 1 });
        const retorno = L.polyline([], { color: '#dc2626', weight: 4, dashArray: '8, 8' });
        const precisao = L.circle(pontos[0], {
            radius: 0, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false
        });
        const fim = L.circleMarker(pontos[pontos.length - 1], {
            radius: 10, color: '#1a73e8', weight: 4, fillColor: '#fff', fillOpacity: 1, interactive: false
        });
        // Seta do técnico: marcador (fica acima dos pinos das caixas).
        const usuario = L.marker(pontos[0], {
            icon: L.divIcon({
                className: 'nav-usuario',
                html: '<div class="nav-usuario-seta"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="#fff"/><path d="M20 6 L30 30 L20 24 L10 30 Z" fill="#1a73e8"/></svg></div>',
                iconSize: [40, 40],
                iconAnchor: [20, 20]
            }),
            interactive: false,
            keyboard: false,
            zIndexOffset: 2000
        });

        // O técnico só aparece no mapa depois da primeira leitura do GPS.
        const grupo = L.layerGroup([percorrida, contorno, restante, retorno, fim]).addTo(this.#map);
        this.#camadas = { grupo, percorrida, contorno, restante, retorno, precisao, usuario, primeiraLeitura: true };
    }

    // ------------------------------------------------------------------
    // Cada leitura do GPS

    #atualizar({ coords, timestamp }) {
        if (!this.#rota) return;
        const { latitude: lat, longitude: lng, accuracy, heading, speed } = coords;
        const rota = this.#rota;
        const c = this.#camadas;
        const agora = timestamp || Date.now();

        const proj = projetarNaRota(rota, lat, lng, this.#progresso);
        this.#progresso = proj.progresso;
        this.#ultimaPosicao = [lat, lng];
        this.#ultimaProjecao = proj;
        const restante = Math.max(0, rota.total - proj.progresso);
        const limite = Math.max(LIMITE_FORA_ROTA_M, Math.min(accuracy || 0, LIMITE_FORA_ROTA_MAX_M));
        const fora = proj.distancia > limite;

        this.#medirVelocidade(speed, proj.progresso, agora);
        this.#atualizarRumo(fora, proj, heading, speed);

        // Mapa
        if (c.primeiraLeitura) {
            c.grupo.addLayer(c.precisao);
            c.grupo.addLayer(c.usuario);
            c.primeiraLeitura = false;
        }
        c.usuario.setLatLng([lat, lng]);
        c.precisao.setLatLng([lat, lng]).setRadius(accuracy || 0);
        const percorridos = [...rota.pontos.slice(0, proj.segmento + 1), proj.latlng];
        const faltam = [proj.latlng, ...rota.pontos.slice(proj.segmento + 1)];
        c.percorrida.setLatLngs(percorridos);
        c.restante.setLatLngs(faltam);
        c.contorno.setLatLngs(faltam);
        c.retorno.setLatLngs(fora ? [[lat, lng], proj.latlng] : []);

        if (this.#seguir) {
            this.#map.setView([lat, lng], Math.max(this.#map.getZoom(), ZOOM_NAVEGACAO), { animate: true });
        }
        this.#aplicarOrientacao();

        // Painel de baixo
        this.#ui.restante.textContent = formatarDistancia(restante);
        this.#ui.tempo.textContent = this.#textoTempo(restante);

        // Situação: fora da rota > chegou > seguindo
        if (fora) {
            this.#aoFicarFora(proj);
        } else {
            if (this.#foraDaRota) {
                this.#foraDaRota = false;
                this.#voz.falar('Você voltou ao trajeto da fibra.', { urgente: true });
            }
            this.#ui.irAoCabo.hidden = true;

            if (restante <= RAIO_CHEGADA_M) {
                this.#aoChegar();
            } else {
                this.#aoSeguir(proj, accuracy);
            }
        }
    }

    #aoFicarFora(proj) {
        const antesDoInicio = proj.progresso === 0;
        const distancia = formatarDistancia(proj.distancia);

        // Seta aponta para o cabo, já descontando o giro do mapa.
        const rumoAoCabo = rumoEntre(this.#rota, this.#ultimaPosicao, proj.latlng);
        this.#mostrarManobra({
            tipo: 'fora',
            distancia,
            texto: antesDoInicio ? 'até o início do cabo' : 'Volte para o trajeto da fibra',
            rotacao: rumoAoCabo + this.#rumoTelaTopo()
        });
        this.#mostrarStatus('Siga a linha vermelha até o cabo.', 'erro');

        this.#ui.irAoCabo.hidden = false;
        this.#ui.irAoCabo.textContent = antesDoInicio
            ? 'Me leve até o início do cabo (Google Maps)'
            : 'Me leve de volta ao cabo (Google Maps)';

        if (!this.#foraDaRota) {
            this.#foraDaRota = true;
            this.#voz.falar(
                antesDoInicio
                    ? `O início do cabo está a ${distanciaFalada(proj.distancia)}.`
                    : 'Você saiu do trajeto da fibra.',
                { urgente: true }
            );
        }
    }

    #aoChegar() {
        this.#mostrarManobra({ tipo: 'chegada', distancia: '', texto: `Você chegou em ${this.#destinoNome}` });
        this.#mostrarStatus('Destino alcançado.', 'ok');
        if (!this.#chegou) {
            this.#chegou = true;
            navigator.vibrate?.([200, 100, 200]);
            this.#voz.falar(`Você chegou em ${this.#destinoNome}.`, { urgente: true });
        }
    }

    #aoSeguir(proj, accuracy) {
        this.#chegou = false;
        const restante = this.#rota.total - proj.progresso;
        const curva = proximaCurva(this.#rota, proj.progresso);
        const manobra = descreverManobra(curva);
        const distancia = curva ? curva.distancia : restante;

        this.#mostrarManobra({
            tipo: curva ? 'curva' : 'reto',
            distancia: formatarDistancia(distancia),
            texto: curva ? manobra.texto : `Siga até ${this.#destinoNome}`,
            rotacao: manobra.rotacao
        });
        this.#mostrarStatus(`No trajeto da fibra · GPS ±${Math.round(accuracy || 0)} m`, 'ok');

        if (curva) this.#avisarCurva(curva, manobra);
    }

    #avisarCurva(curva, manobra) {
        const jaAvisado = this.#avisosCurva.get(curva.indice);
        if (curva.distancia <= AVISO_CURVA_PERTO_M) {
            if (jaAvisado !== 'perto') {
                this.#avisosCurva.set(curva.indice, 'perto');
                this.#voz.falar(`${manobra.texto} agora.`, { urgente: true });
            }
        } else if (curva.distancia <= AVISO_CURVA_LONGE_M && !jaAvisado) {
            this.#avisosCurva.set(curva.indice, 'longe');
            this.#voz.falar(`Em ${distanciaFalada(curva.distancia)}, ${manobra.texto.toLowerCase()}.`);
        }
    }

    // ------------------------------------------------------------------
    // Velocidade e tempo

    #medirVelocidade(speed, progresso, agora) {
        let medida = typeof speed === 'number' && speed >= 0 ? speed : null;
        if (medida === null && this.#amostraProgresso) {
            const dt = (agora - this.#amostraProgresso.tempo) / 1000;
            if (dt >= 2) medida = Math.abs(progresso - this.#amostraProgresso.progresso) / dt;
        }
        if (!this.#amostraProgresso || (agora - this.#amostraProgresso.tempo) >= 2000) {
            this.#amostraProgresso = { progresso, tempo: agora };
        }
        if (medida !== null && medida > 0.3) {
            this.#velocidade = this.#velocidade === null ? medida : this.#velocidade * 0.8 + medida * 0.2;
        }
    }

    #textoTempo(metros) {
        const velocidade = this.#velocidade ?? VELOCIDADE_A_PE_MS;
        const minutos = Math.max(1, Math.round(metros / velocidade / 60));
        return minutos >= 60 ? `${Math.floor(minutos / 60)} h ${minutos % 60} min` : `${minutos} min`;
    }

    // ------------------------------------------------------------------
    // Direção e giro do mapa

    #atualizarRumo(fora, proj, headingGps, speed) {
        let rumo = null;
        if (!fora) {
            // No trajeto, a direção é a do próprio cabo: estável, sem tremer.
            rumo = rumoDoTrecho(this.#rota, proj.segmento);
        } else if (typeof headingGps === 'number' && !Number.isNaN(headingGps) && (speed ?? 0) >= VELOCIDADE_RUMO_GPS_MS) {
            rumo = headingGps;
        } else if (this.#rumoBussola !== null) {
            rumo = this.#rumoBussola;
        }
        if (rumo !== null) this.#rumo = rumo;
    }

    #aoMudarBussola(rumo) {
        this.#rumoBussola = rumo;
        // Parado e fora do cabo, a bússola é quem diz para onde se está virado.
        if (this.#foraDaRota) {
            this.#rumo = rumo;
            this.#aplicarOrientacao();
            if (this.#ultimaProjecao) this.#aoFicarFora(this.#ultimaProjecao);
        }
    }

    #aplicarOrientacao() {
        if (this.#modoDirecao && this.#rumo !== null) {
            this.#girarMapa(-this.#rumo);
        } else {
            this.#girarMapa(0);
        }
        this.#atualizarSetaUsuario();
    }

    #girarMapa(bearing, forcar = false) {
        if (typeof this.#map.setBearing !== 'function') return;
        const atual = this.#map.getBearing();
        if (forcar || Math.abs(diferencaGraus(atual, bearing)) >= GIRO_MINIMO_GRAUS) {
            this.#map.setBearing(bearing);
        }
    }

    /** Para onde aponta o topo da tela, em relação ao norte (giro do mapa). */
    #rumoTelaTopo() {
        return typeof this.#map.getBearing === 'function' ? this.#map.getBearing() : 0;
    }

    #atualizarSetaUsuario() {
        const el = this.#camadas?.usuario.getElement()?.querySelector('.nav-usuario-seta');
        if (!el) return;
        const alvo = (this.#rumo ?? 0) + this.#rumoTelaTopo();
        // Soma só a menor diferença: de 350° para 10° a seta gira 20°, não 340°.
        this.#rotacaoSeta += diferencaGraus(this.#rotacaoSeta, alvo);
        el.style.transform = `rotate(${this.#rotacaoSeta}deg)`;
    }

    #alternarOrientacao() {
        this.#modoDirecao = !this.#modoDirecao;
        this.#ui.orientacao.classList.toggle('ativo', this.#modoDirecao);
        this.#ui.orientacao.setAttribute('aria-label',
            this.#modoDirecao ? 'Mapa girando com a direção. Tocar para norte para cima' : 'Norte para cima. Tocar para girar com a direção');
        this.#aplicarOrientacao();
        if (this.#foraDaRota && this.#ultimaProjecao) this.#aoFicarFora(this.#ultimaProjecao);
    }

    // ------------------------------------------------------------------
    // Interface

    #mostrarManobra({ tipo, distancia, texto, rotacao = 0 }) {
        const { manobra, manobraIcone, manobraDist, manobraTexto } = this.#ui;
        manobra.dataset.tipo = tipo;
        if (manobraIcone.dataset.icone !== (tipo === 'chegada' ? 'chegada' : 'seta')) {
            manobraIcone.innerHTML = tipo === 'chegada' ? ICONE_CHEGADA : ICONE_SETA;
            manobraIcone.dataset.icone = tipo === 'chegada' ? 'chegada' : 'seta';
        }
        manobraIcone.style.transform = tipo === 'chegada' ? '' : `rotate(${rotacao}deg)`;
        manobraIcone.hidden = tipo === 'aguardando';
        manobraDist.textContent = distancia;
        manobraTexto.textContent = texto;
    }

    #mostrarStatus(texto, tipo) {
        this.#ui.status.textContent = texto;
        this.#ui.status.dataset.tipo = tipo;
    }

    #alternarVoz() {
        const ativa = this.#voz.alternar();
        this.#atualizarBotaoVoz();
        if (ativa) this.#voz.falar('Voz ligada.');
    }

    #atualizarBotaoVoz() {
        const ativa = this.#voz.ativa;
        this.#ui.voz.classList.toggle('desligado', !ativa);
        this.#ui.voz.setAttribute('aria-label', ativa ? 'Silenciar voz' : 'Ligar voz');
        this.#ui.voz.disabled = !this.#voz.disponivel;
    }

    #abrirGoogleMaps() {
        const destino = this.#ultimaProjecao?.latlng ?? this.#rota?.pontos[0];
        if (!destino) return;
        const [lat, lng] = destino.map((v) => v.toFixed(6));
        const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
        window.open(url, '_blank', 'noopener');
    }

    #erroGps(erro) {
        this.#mostrarStatus(MENSAGENS_ERRO_GPS[erro.code] ?? 'Erro ao ler o GPS.', erro.code === 3 ? 'aviso' : 'erro');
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
