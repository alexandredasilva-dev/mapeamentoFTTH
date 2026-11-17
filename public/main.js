import { CTO } from './caixas/CTO.js';
import { CEO } from './caixas/CEO.js';
import { MenuManager } from './interface/MenuManager.js';
import { NetworkGraph } from './domain/NetworkGraph.js';
import { criarNetworkRepository } from './services/NetworkRepository.js';
import { NetworkStore } from './domain/store.js';
import { criarNo } from './domain/no.js';
import { LeafletRenderer, conectarStoreAoRenderer } from './map/leaflet-renderer.js';
import { db } from './services/firebaseConfig.js';
import { observarUsuario, entrarComGoogle, sair } from './services/auth.js';
import { TelaAcesso } from './interface/TelaAcesso.js';
import { BuscaEndereco } from './interface/BuscaEndereco.js';
// **[NOVO]** Importação do motor de atenuação
import { AttenuationEngine } from './domain/attenuation-engine.js';
import { FiberNavigator } from './navigation/FiberNavigator.js';

const attenuationEngine = new AttenuationEngine();

// Inicialização do mapa com suporte a Canvas para alta performance
const ehCelular = L.Browser.mobile;
const map = L.map('map', {
    preferCanvas: true,
    // Cabo é uma linha fina: no dedo, aceita toque a até 15 px da linha.
    renderer: L.canvas({ tolerance: ehCelular ? 15 : 5 }),
    // No celular o zoom é por pinça; os botões +/- só ocupariam espaço.
    zoomControl: !ehCelular,
    // Rotação só pela navegação (direção para cima); o dedo não gira o mapa.
    rotate: true,
    bearing: 0,
    touchRotate: false,
    shiftKeyRotate: false,
    rotateControl: false
}).setView([-3.7319, -38.5267], 13);

if (!ehCelular) map.zoomControl.setPosition('bottomright');

// Ao abrir um popup, o mapa desliza para ele não ficar embaixo da barra de cima.
L.Popup.mergeOptions({
    autoPanPaddingTopLeft: L.point(10, ehCelular ? 90 : 110),
    autoPanPaddingBottomRight: L.point(10, 20)
});

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    // CORS: permite ao service worker guardar o mapa já visto para usar sem sinal.
    crossOrigin: true,
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

const redeGraph = new NetworkGraph();
const store = new NetworkStore();
const NetworkRepository = criarNetworkRepository(db, 'rede-principal-01');

const renderer = new LeafletRenderer(map, {
    podeAbrirPopup: () => menuManager.modoAtivo === 'NAVEGACAO' && !movendo,
    criarPopup: (col, ent) => {
        if (col === 'nos') {
            const caixaObj = ent.tipo === 'CTO' 
                ? new CTO(ent.id, ent.nome, ent.coords, ent.portasAtendimento)
                : new CEO(ent.id, ent.nome, ent.coords, ent.qtdFusoes);
            const conteudo = caixaObj.obterElementoPopup();
            conteudo.appendChild(criarBotaoEditar(`Editar ${ent.tipo}`, () => menuManager.abrirEdicaoCaixa(store.get('nos', ent.id))));
            conteudo.appendChild(criarBotaoExcluir(`Excluir ${ent.tipo}`, () => excluirCaixa(ent.id)));
            return conteudo;
        } else {
            // **[ATUALIZADO]** Cálculo dinâmico de atenuação para cabos usando o motor
            const metros = ent.metragem || 0;
            const orcamentoCabo = attenuationEngine.calcularOrcamentoPotencia(
                [{ comprimento: metros }], 
                { wavelength: 1310 }
            );

            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = `
                <b>${ent.nome}</b><br>
                Capacidade: <b>${ent.capacidadeFo} FO</b><br>
                Metragem: <b>${metros.toFixed(1)} metros</b><br>
                Atenuação do Cabo: <b>${orcamentoCabo.perdasCaboDb} dB</b><br>
                Perda Total Estimada: <b>${orcamentoCabo.perdaTotalDb} dB</b>
            `;
            tempDiv.appendChild(criarBotoesNavegacao(ent));
            tempDiv.appendChild(criarBotaoEditar('Editar cabo', () => menuManager.abrirEdicaoCabo(store.get('cabos', ent.id))));
            tempDiv.appendChild(criarBotaoExcluir('Excluir Cabo', () => excluirCabo(ent.id)));
            return tempDiv;
        }
    }
});

conectarStoreAoRenderer(store, renderer);

// ---------- Edição de caixas e cabos ----------
function criarBotaoEditar(rotulo, aoClicar) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn popup-editar';
    botao.textContent = `✏️ ${rotulo}`;
    botao.addEventListener('click', () => {
        map.closePopup();
        aoClicar();
    });
    return botao;
}

/** Metragem e perda de um cabo a partir do trajeto e da capacidade. */
function medirCabo(rota, capacidadeFo) {
    let metragem = 0;
    for (let i = 0; i < rota.length - 1; i++) {
        metragem += L.latLng(rota[i]).distanceTo(L.latLng(rota[i + 1]));
    }
    const orcamento = attenuationEngine.calcularOrcamentoPotencia(
        [{ comprimento: metragem }],
        { wavelength: 1310, numFusoes: 2, tipoSplitter: capacidadeFo > 8 ? '1:16' : '1:8' }
    );
    return { metragem, perdaDb: orcamento.perdaTotalDb };
}

function aplicarNoEditado(novo, antigo) {
    // A porta interna leva o nome da caixa: tira a antiga antes de religar.
    redeGraph.removeNode(portaInternaDaCaixa(antigo));
    aplicarNo(novo);
    // Popups dos cabos mostram o nome das caixas ("Navegar até…"): redesenha.
    if (novo.nome !== antigo.nome) {
        for (const c of store.all('cabos')) {
            if (c.origemId === novo.id || c.destinoId === novo.id) store.upsert('cabos', c);
        }
    }
}

/** Aplica na hora e salva; se o banco recusar, volta como estava. */
function salvarEdicao(col, novo, antigo) {
    const aplicar = col === 'nos' ? aplicarNoEditado : aplicarCabo;
    const salvar = col === 'nos' ? NetworkRepository.salvarNo : NetworkRepository.salvarCabo;
    aplicar(novo, antigo);
    salvar(novo).catch((erro) => {
        console.error('Erro ao salvar edição:', erro);
        aplicar(antigo, novo);
        alert(`Não foi possível salvar ${antigo.nome}: ${mensagemErro(erro)}`);
    });
}

function salvarEdicaoCaixa(dados) {
    const atual = store.get('nos', dados.id);
    if (!atual) return;
    const novo = { ...atual, nome: dados.nome.trim() };
    if (atual.tipo === 'CTO') novo.portasAtendimento = dados.portasAtendimento;
    else novo.qtdFusoes = dados.qtdFusoes;
    salvarEdicao('nos', novo, atual);
}

function salvarEdicaoCabo(dados) {
    const atual = store.get('cabos', dados.id);
    if (!atual) return;
    const novo = {
        ...atual,
        nome: dados.nome,
        capacidadeFo: dados.capacidadeFo,
        sobraA: dados.sobraA,
        sobraB: dados.sobraB,
        ...medirCabo(atual.rota, dados.capacidadeFo)
    };
    salvarEdicao('cabos', novo, atual);
}

// ---------- Exclusão de caixas e cabos ----------
function criarBotaoExcluir(rotulo, aoClicar) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn btn-danger popup-excluir';
    botao.textContent = `🗑️ ${rotulo}`;
    botao.addEventListener('click', aoClicar);
    const area = document.createElement('div');
    area.className = 'popup-perigo';
    area.appendChild(botao);
    return area;
}

function portaInternaDaCaixa(caixa) {
    return caixa.tipo === 'CTO' ? `spl:${caixa.nome}:in` : `ceo:${caixa.nome}:bandeja:1`;
}

function excluirCaixa(id) {
    const caixa = store.get('nos', id);
    if (!caixa) return;

    // Não apaga em cascata: um cabo sem caixa na ponta vira lixo no mapa.
    const ligados = store.all('cabos').filter(c => c.origemId === id || c.destinoId === id);
    if (ligados.length > 0) {
        const nomes = ligados.map(c => c.nome).join(', ');
        alert(`${caixa.nome} tem ${ligados.length} cabo(s) ligado(s): ${nomes}.\nExclua os cabos primeiro.`);
        return;
    }

    if (!confirm(`Excluir ${caixa.tipo} ${caixa.nome}? Isso não pode ser desfeito.`)) return;

    // Some do mapa na hora; sem sinal, a exclusão fica na fila e sobe depois.
    map.closePopup();
    removerNoLocal(caixa);
    NetworkRepository.removerNo(id).catch((erro) => {
        console.error('Erro ao excluir caixa:', erro);
        aplicarNo(caixa);
        alert(`Não foi possível excluir ${caixa.nome}: ${mensagemErro(erro)}`);
    });
}

function excluirCabo(id) {
    const cabo = store.get('cabos', id);
    if (!cabo) return;
    if (!confirm(`Excluir o cabo ${cabo.nome}? Isso não pode ser desfeito.`)) return;

    map.closePopup();
    removerCaboLocal(cabo);
    NetworkRepository.removerCabo(id).catch((erro) => {
        console.error('Erro ao excluir cabo:', erro);
        aplicarCabo(cabo);
        alert(`Não foi possível excluir ${cabo.nome}: ${mensagemErro(erro)}`);
    });
}

// ---------- Navegação seguindo a fibra ----------
const navegador = new FiberNavigator(map);
const btnNavegacao = document.getElementById('btn-navegacao');
let caboEmNavegacaoId = null;

function nomeDaCaixa(id, padrao) {
    return store.get('nos', id)?.nome ?? padrao;
}

function criarBotoesNavegacao(cabo) {
    const caixa = document.createElement('div');
    caixa.className = 'popup-nav';

    const sentidos = [
        { inverter: false, destinoId: cabo.destinoId, padrao: 'destino' },
        { inverter: true, destinoId: cabo.origemId, padrao: 'origem' }
    ];

    for (const { inverter, destinoId, padrao } of sentidos) {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'btn';
        // Lê o nome na hora de montar o popup; textContent evita injetar HTML.
        botao.textContent = `🧭 Navegar até ${nomeDaCaixa(destinoId, padrao)}`;
        botao.addEventListener('click', () => iniciarNavegacao(cabo.id, inverter));
        caixa.appendChild(botao);
    }
    return caixa;
}

function iniciarNavegacao(caboId, inverter) {
    const cabo = store.get('cabos', caboId);
    if (!cabo?.rota || cabo.rota.length < 2) {
        alert('Este cabo não tem trajeto desenhado.');
        return;
    }
    const pontos = inverter ? [...cabo.rota].reverse() : [...cabo.rota];
    caboEmNavegacaoId = caboId;
    const destinoId = inverter ? cabo.origemId : cabo.destinoId;
    navegador.iniciar({
        pontos,
        nomeCabo: cabo.nome,
        nomeDestino: nomeDaCaixa(destinoId, inverter ? 'origem do cabo' : 'fim do cabo')
    });
}

navegador.onMudanca((ativo) => {
    if (!ativo) caboEmNavegacaoId = null;
    btnNavegacao.querySelector('.icone').textContent = ativo ? '⏹' : '🧭';
    btnNavegacao.querySelector('.rotulo-longo').textContent = ativo ? 'Parar Navegação' : 'Iniciar Navegação';
    btnNavegacao.querySelector('.rotulo-curto').textContent = ativo ? 'Parar' : 'Navegar';
    btnNavegacao.classList.toggle('ativo', ativo);
});

btnNavegacao.addEventListener('click', () => {
    if (navegador.ativo) {
        navegador.parar();
    } else {
        alert('Toque em um cabo no mapa e escolha "Navegar até…" para seguir o trajeto da fibra.');
    }
});

document.getElementById('btn-gps').addEventListener('click', () => navegador.mostrarMinhaPosicao());

let trancandoFibraAtivo = false;
let origemFibra = null;
let pontosIntermediarios = [];
let linhaTemporaria = null;

// ---------- Rede: aplicar no mapa e no grafo ----------
// As mesmas funções servem para o que o próprio celular cria e para o que
// chega de outro técnico pela sincronização.

function aplicarNo(dados) {
    if (dados.tipo === 'CTO') {
        redeGraph.connect(dados.id, portaInternaDaCaixa(dados), 'interno', 0);
    } else {
        redeGraph.connect(dados.id, portaInternaDaCaixa(dados), 'fusao', 0.1);
    }
    store.upsert('nos', dados);
}

function removerNoLocal(dados) {
    store.remove('nos', dados.id);
    redeGraph.removeNode(portaInternaDaCaixa(dados));
    redeGraph.removeNode(dados.id);
}

function aplicarCabo(dados) {
    redeGraph.connect(dados.origemId, dados.destinoId, `cabo_${dados.capacidadeFo}fo`, dados.perdaDb);
    store.upsert('cabos', dados);
}

function removerCaboLocal(dados) {
    if (caboEmNavegacaoId === dados.id) navegador.parar();
    store.remove('cabos', dados.id);
    // Só desliga as caixas no grafo se nenhum outro cabo liga as duas.
    const outroCaboIgual = store.all('cabos').some(c =>
        (c.origemId === dados.origemId && c.destinoId === dados.destinoId) ||
        (c.origemId === dados.destinoId && c.destinoId === dados.origemId));
    if (!outroCaboIgual) redeGraph.disconnect(dados.origemId, dados.destinoId);
}

function mensagemErro(erro) {
    const codigo = erro?.cause?.code ?? erro?.code;
    if (codigo === 'permission-denied') return 'seu acesso não permite alterar a rede.';
    return erro?.message ?? 'erro desconhecido.';
}

// ---------- Sincronização em tempo real ----------
const indicadorSync = document.getElementById('status-sync');
const pendentes = new Set();
let pararSincronizacao = null;

function atualizarIndicadorSync() {
    const online = navigator.onLine;
    let estado = 'ok';
    let texto = 'Tudo salvo';
    if (!online) {
        estado = 'offline';
        texto = pendentes.size ? `Sem sinal · ${pendentes.size} alteração(ões) no celular` : 'Sem sinal';
    } else if (pendentes.size) {
        estado = 'enviando';
        texto = 'Salvando…';
    }
    indicadorSync.dataset.estado = estado;
    document.body.dataset.sync = estado; // cor da bolinha no botão da conta
    indicadorSync.title = texto;
    indicadorSync.setAttribute('aria-label', texto);
    indicadorSync.querySelector('.sync-texto').textContent = texto;
}
window.addEventListener('online', atualizarIndicadorSync);
window.addEventListener('offline', atualizarIndicadorSync);

function iniciarSincronizacao(usuario) {
    pararSincronizacao?.();
    let primeiraResposta = true;
    pararSincronizacao = NetworkRepository.observarRede({
        onChange: ({ col, op, ent, pendente }) => {
            if (primeiraResposta) {
                primeiraResposta = false;
                telaAcesso.esconder();
            }
            const chave = `${col}:${ent.id}`;
            if (pendente) pendentes.add(chave); else pendentes.delete(chave);

            if (op === 'remove') {
                if (store.get(col, ent.id)) {
                    col === 'nos' ? removerNoLocal(ent) : removerCaboLocal(ent);
                }
            } else {
                // A mesma versão volta quando o servidor confirma: não redesenha à toa.
                const atual = store.get(col, ent.id);
                const mesmaVersao = atual && atual.rev === ent.rev && op === 'update';
                if (!mesmaVersao) col === 'nos' ? aplicarNo(ent) : aplicarCabo(ent);
            }
            atualizarIndicadorSync();
        },
        onError: (erro) => {
            console.error(erro);
            const codigo = erro?.cause?.code;
            if (codigo === 'permission-denied') {
                pararSincronizacao?.();
                pararSincronizacao = null;
                limparRedeLocal();
                telaAcesso.mostrar('negado', { email: usuario.email });
            } else {
                telaAcesso.mostrar('erro', { detalhe: 'Falha ao ler a rede. Verifique a internet e tente de novo.' });
            }
        }
    });
    // Rede vazia não dispara nenhuma mudança: libera a tela mesmo assim.
    setTimeout(() => {
        if (primeiraResposta && pararSincronizacao) {
            primeiraResposta = false;
            telaAcesso.esconder();
        }
    }, 4000);
}

function limparRedeLocal() {
    navegador.parar();
    for (const cabo of store.all('cabos')) removerCaboLocal(cabo);
    for (const no of store.all('nos')) removerNoLocal(no);
    pendentes.clear();
}

const menuManager = new MenuManager(
    async (dadosCaixa) => {
        if (dadosCaixa.id) {
            salvarEdicaoCaixa(dadosCaixa);
            return;
        }
        try {
            const coords = [dadosCaixa.lat, dadosCaixa.lng];
            const novoNo = criarNo({
                tipo: dadosCaixa.tipo,
                nome: dadosCaixa.nome,
                lat: coords[0],
                lng: coords[1],
                atributos: {
                    portasAtendimento: dadosCaixa.portasAtendimento || 16,
                    qtdFusoes: dadosCaixa.qtdFusoes || 48
                }
            });

            aplicarNo(novoNo);
            NetworkRepository.salvarNo(novoNo).catch((erro) => {
                console.error('Erro ao salvar caixa:', erro);
                removerNoLocal(novoNo);
                alert(`Não foi possível salvar ${novoNo.nome}: ${mensagemErro(erro)}`);
            });
        } catch (erroValidacao) {
            alert(erroValidacao.message);
            console.error(erroValidacao);
        }
    },
    async (dadosCabo) => {
        if (dadosCabo.id) {
            salvarEdicaoCabo(dadosCabo);
            return;
        }
        if (!origemFibra || !window.caixaDestinoPendente) return;

        const origem = origemFibra;
        const destino = window.caixaDestinoPendente;
        const coordsOrigem = origem.marker.getLatLng();
        const coordsDestino = destino.marker.getLatLng();

        const rotaCompleta = [
            [coordsOrigem.lat, coordsOrigem.lng],
            ...pontosIntermediarios.map(p => [p.lat, p.lng]),
            [coordsDestino.lat, coordsDestino.lng]
        ];

        const medidas = medirCabo(rotaCompleta, dadosCabo.capacidadeFo);

        const caboId = crypto.randomUUID();
        const novoCabo = {
            id: caboId,
            nome: dadosCabo.nome,
            capacidadeFo: dadosCabo.capacidadeFo,
            origemId: origem.caixa.id,
            destinoId: destino.caixa.id,
            rota: rotaCompleta,
            metragem: medidas.metragem,
            perdaDb: medidas.perdaDb,
            sobraA: dadosCabo.sobraA,
            sobraB: dadosCabo.sobraB,
            status: 'planejado'
        };

        aplicarCabo(novoCabo);
        limparEstadoFibra();
        menuManager.limparModo();

        NetworkRepository.salvarCabo(novoCabo).catch((erro) => {
            console.error('Erro ao salvar cabo:', erro);
            removerCaboLocal(novoCabo);
            alert(`Não foi possível salvar ${novoCabo.nome}: ${mensagemErro(erro)}`);
        });
    }
);

map.on('click', (e) => {
    if (movendo) {
        movendo.marker.setLatLng(e.latlng);
        return;
    }
    if (menuManager.modoAtivo === 'CAIXAS') {
        menuManager.abrirModalCaixa(e.latlng.lat, e.latlng.lng);
    } else if (menuManager.modoAtivo === 'FIBRAS' && trancandoFibraAtivo) {
        pontosIntermediarios.push(e.latlng);
        atualizarLinhaTemporaria();
        atualizarInstrucaoTracado();
    }
});

function tratarCliqueElemento(caixa, marker) {
    if (menuManager.modoAtivo !== 'FIBRAS') return;

    // Sem alert(): no Android, um alerta no meio do toque deixa o mapa
    // "grudado" no dedo e ele sai andando. Instruções vão na barra de cima.
    if (!origemFibra) {
        origemFibra = { caixa, marker };
        trancandoFibraAtivo = true;
        pontosIntermediarios = [];
        marker.getElement()?.classList.add('ftth-marker--origem');
        navigator.vibrate?.(30);
        atualizarInstrucaoTracado();
    } else {
        if (origemFibra.caixa.id === caixa.id) {
            avisarTracado('Escolha uma caixa diferente da origem');
            return;
        }
        if (refazendoCaboId) {
            concluirRefazerTrajeto(caixa, marker);
            return;
        }
        window.caixaDestinoPendente = { caixa, marker };
        if (linhaTemporaria) {
            map.removeLayer(linhaTemporaria);
            linhaTemporaria = null;
        }
        menuManager.abrirModalFibra();
    }
}

renderer.onFeatureClick(({ col, id }) => {
    if (col === 'nos') {
        const ent = store.get('nos', id);
        if (ent) {
            const caixaObj = ent.tipo === 'CTO' 
                ? new CTO(ent.id, ent.nome, ent.coords, ent.portasAtendimento)
                : new CEO(ent.id, ent.nome, ent.coords, ent.qtdFusoes);
            
            const layerObj = renderer.layers.nos.get(id);
            if (layerObj) {
                tratarCliqueElemento(caixaObj, layerObj);
            }
        }
    }
});

function atualizarLinhaTemporaria() {
    if (!origemFibra) return;
    const coordsOrigem = origemFibra.marker.getLatLng();
    const pontos = [
        [coordsOrigem.lat, coordsOrigem.lng],
        ...pontosIntermediarios.map(p => [p.lat, p.lng])
    ];

    if (linhaTemporaria) {
        linhaTemporaria.setLatLngs(pontos);
    } else {
        linhaTemporaria = L.polyline(pontos, {
            color: '#3498db',
            weight: 3,
            dashArray: '5, 5',
            opacity: 0.8
        }).addTo(map);
    }
}

function limparEstadoFibra() {
    origemFibra?.marker.getElement()?.classList.remove('ftth-marker--origem');
    trancandoFibraAtivo = false;
    origemFibra = null;
    pontosIntermediarios = [];
    if (linhaTemporaria) {
        map.removeLayer(linhaTemporaria);
        linhaTemporaria = null;
    }
    window.caixaDestinoPendente = null;
    refazendoCaboId = null;
    atualizarInstrucaoTracado();
}

// ---------- Refazer o trajeto de um cabo ----------
let refazendoCaboId = null;

function iniciarRefazerTrajeto(caboId) {
    const cabo = store.get('cabos', caboId);
    const origem = cabo && store.get('nos', cabo.origemId);
    const marker = cabo && renderer.layers.nos.get(cabo.origemId);
    if (!cabo || !origem || !marker || !store.get('nos', cabo.destinoId)) {
        alert('Não dá para refazer o trajeto: uma das caixas deste cabo não existe mais.');
        return;
    }
    map.closePopup();
    if (menuManager.modoAtivo !== 'FIBRAS') menuManager.alternarModo('FIBRAS');
    else limparEstadoFibra();

    refazendoCaboId = caboId;
    origemFibra = { caixa: { id: origem.id, nome: origem.nome }, marker };
    trancandoFibraAtivo = true;
    pontosIntermediarios = [];
    marker.getElement()?.classList.add('ftth-marker--origem');
    atualizarLinhaTemporaria();
    atualizarInstrucaoTracado();
}

function concluirRefazerTrajeto(caixa, marker) {
    const cabo = store.get('cabos', refazendoCaboId);
    if (!cabo) {
        limparEstadoFibra();
        menuManager.limparModo();
        return;
    }
    if (caixa.id !== cabo.destinoId) {
        avisarTracado(`Termine na caixa ${nomeDaCaixa(cabo.destinoId, 'de destino')}`);
        return;
    }
    const inicio = origemFibra.marker.getLatLng();
    const fim = marker.getLatLng();
    const rota = [
        [inicio.lat, inicio.lng],
        ...pontosIntermediarios.map((p) => [p.lat, p.lng]),
        [fim.lat, fim.lng]
    ];
    limparEstadoFibra();
    menuManager.limparModo();
    salvarEdicao('cabos', { ...cabo, rota, ...medirCabo(rota, cabo.capacidadeFo) }, cabo);
}

// ---------- Mover caixa ----------
const acoesMover = document.getElementById('acoes-mover');
let movendo = null; // { id, original: [lat, lng], marker }

function iniciarMoverCaixa(id) {
    const caixa = store.get('nos', id);
    const marker = renderer.layers.nos.get(id);
    if (!caixa || !marker) return;
    if (movendo) cancelarMoverCaixa();
    map.closePopup();
    menuManager.limparModo();

    movendo = { id, original: [...caixa.coords], marker };
    marker.getElement()?.classList.add('ftth-marker--origem');
    marker.dragging?.enable();
    acoesMover.hidden = false;
    menuManager.mostrarInstrucao(`Movendo ${caixa.nome}: toque no lugar certo (ou arraste o pino) e confirme`);
}

function encerrarMover() {
    movendo.marker.dragging?.disable();
    movendo.marker.getElement()?.classList.remove('ftth-marker--origem');
    movendo = null;
    acoesMover.hidden = true;
    menuManager.limparModo();
}

function cancelarMoverCaixa() {
    if (!movendo) return;
    movendo.marker.setLatLng(movendo.original);
    encerrarMover();
}

function confirmarMoverCaixa() {
    if (!movendo) return;
    const { lat, lng } = movendo.marker.getLatLng();
    const id = movendo.id;
    encerrarMover();

    const atual = store.get('nos', id);
    if (!atual) return;
    salvarEdicao('nos', { ...atual, coords: [lat, lng] }, atual);

    // As pontas dos cabos ligados acompanham a caixa.
    for (const cabo of store.all('cabos')) {
        if (cabo.origemId !== id && cabo.destinoId !== id) continue;
        const rota = cabo.rota.map((p) => [...p]);
        if (cabo.origemId === id) rota[0] = [lat, lng];
        if (cabo.destinoId === id) rota[rota.length - 1] = [lat, lng];
        salvarEdicao('cabos', { ...cabo, rota, ...medirCabo(rota, cabo.capacidadeFo) }, cabo);
    }
}

document.getElementById('btn-mover-confirmar').addEventListener('click', confirmarMoverCaixa);
document.getElementById('btn-mover-cancelar').addEventListener('click', cancelarMoverCaixa);
document.getElementById('btn-mover-gps').addEventListener('click', () => {
    if (!movendo) return;
    if (!('geolocation' in navigator) || !window.isSecureContext) {
        alert('O GPS só funciona em HTTPS e em navegadores com localização.');
        return;
    }
    navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
            if (!movendo) return;
            const ponto = [coords.latitude, coords.longitude];
            movendo.marker.setLatLng(ponto);
            map.setView(ponto, Math.max(map.getZoom(), 18));
        },
        () => alert('Não foi possível obter a sua localização.'),
        { enableHighAccuracy: true, timeout: 15000 }
    );
});

// ---------- Busca de endereço ----------
const buscaEndereco = new BuscaEndereco(map, {
    aoAdicionarCaixa: (lat, lng) => {
        if (menuManager.modoAtivo !== 'CAIXAS') menuManager.alternarModo('CAIXAS');
        menuManager.abrirModalCaixa(lat, lng);
    }
});

// ---------- Barra de instruções do traçado ----------
const acoesTracado = document.getElementById('acoes-tracado');
const btnDesfazerPonto = document.getElementById('btn-desfazer-ponto');
let avisoTemporario = null;

function atualizarInstrucaoTracado() {
    const tracando = menuManager.modoAtivo === 'FIBRAS';
    acoesTracado.hidden = !tracando;
    btnDesfazerPonto.disabled = pontosIntermediarios.length === 0;
    if (!tracando || avisoTemporario) return;
    if (!origemFibra) {
        menuManager.mostrarInstrucao('Toque na caixa de origem do cabo');
        return;
    }
    const n = pontosIntermediarios.length;
    const pontos = n ? ` · ${n} ponto${n > 1 ? 's' : ''}` : '';
    const caboRefeito = refazendoCaboId && store.get('cabos', refazendoCaboId);
    if (caboRefeito) {
        menuManager.mostrarInstrucao(`Refazendo ${caboRefeito.nome}${pontos} · toque nas esquinas a partir de ${origemFibra.caixa.nome} e por último em ${nomeDaCaixa(caboRefeito.destinoId, 'destino')}`);
        return;
    }
    menuManager.mostrarInstrucao(`Origem: ${origemFibra.caixa.nome}${pontos} · toque nas esquinas e por último na caixa de destino`);
}

function avisarTracado(texto) {
    clearTimeout(avisoTemporario);
    menuManager.mostrarInstrucao(texto);
    navigator.vibrate?.([40, 60, 40]);
    avisoTemporario = setTimeout(() => {
        avisoTemporario = null;
        atualizarInstrucaoTracado();
    }, 2500);
}

btnDesfazerPonto.addEventListener('click', () => {
    pontosIntermediarios.pop();
    atualizarLinhaTemporaria();
    atualizarInstrucaoTracado();
});

document.getElementById('btn-cancelar-tracado').addEventListener('click', () => {
    limparEstadoFibra();
    menuManager.limparModo();
});

menuManager.aoMoverCaixa = iniciarMoverCaixa;
menuManager.aoRefazerTrajeto = iniciarRefazerTrajeto;

// Sair do modo Fibra (ou trocar de modo) descarta o traçado pela metade.
menuManager.aoMudarModo((modo) => {
    if (modo !== 'NAVEGACAO' && movendo) cancelarMoverCaixa();
    if (modo !== 'NAVEGACAO') buscaEndereco.fechar();
    if (modo !== 'FIBRAS' && (origemFibra || pontosIntermediarios.length)) limparEstadoFibra();
    map.closePopup();
    atualizarInstrucaoTracado();
});

// ---------- Login ----------
const telaAcesso = new TelaAcesso({
    aoEntrar: () => entrarComGoogle().catch((erro) => {
        console.error(erro);
        telaAcesso.mostrar('erro', { detalhe: `Falha no login (${erro.code ?? erro.message}). Tente de novo.` });
    }),
    aoTentarDeNovo: () => {
        const usuario = usuarioAtual;
        if (!usuario) return;
        telaAcesso.mostrar('carregando');
        iniciarSincronizacao(usuario);
    },
    aoTrocarConta: () => sair()
});

const btnConta = document.getElementById('btn-conta');
let usuarioAtual = null;

btnConta.addEventListener('click', () => {
    if (!usuarioAtual) return;
    if (confirm(`Conectado como ${usuarioAtual.email}.\n\nSair da conta?`)) sair();
});

telaAcesso.mostrar('carregando');
observarUsuario((usuario) => {
    usuarioAtual = usuario;
    if (!usuario) {
        pararSincronizacao?.();
        pararSincronizacao = null;
        limparRedeLocal();
        btnConta.hidden = true;
        telaAcesso.mostrar('entrar');
        return;
    }
    btnConta.hidden = false;
    btnConta.querySelector('.conta-inicial').textContent = (usuario.displayName || usuario.email || '?').trim()[0].toUpperCase();
    btnConta.setAttribute('aria-label', `Conta: ${usuario.email}`);
    telaAcesso.mostrar('carregando');
    iniciarSincronizacao(usuario);
    atualizarIndicadorSync();
});

window.redeGraph = redeGraph;

// App instalável e funcionando sem sinal
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((erro) => console.warn('Service worker não registrado:', erro));
    });
}