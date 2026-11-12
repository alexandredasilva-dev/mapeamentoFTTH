import { CTO } from './caixas/CTO.js';
import { CEO } from './caixas/CEO.js';
import { MenuManager } from './interface/MenuManager.js';
import { NetworkGraph } from './domain/NetworkGraph.js';
import { criarNetworkRepository } from './services/NetworkRepository.js';
import { NetworkStore } from './domain/store.js';
import { criarNo } from './domain/no.js';
import { LeafletRenderer, conectarStoreAoRenderer } from './map/leaflet-renderer.js';
import { db } from './services/firebaseConfig.js';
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
    attribution: '© OpenStreetMap contributors'
}).addTo(map);

const redeGraph = new NetworkGraph();
const store = new NetworkStore();
const NetworkRepository = criarNetworkRepository(db, 'rede-principal-01');

const renderer = new LeafletRenderer(map, {
    criarPopup: (col, ent) => {
        if (col === 'nos') {
            const caixaObj = ent.tipo === 'CTO' 
                ? new CTO(ent.id, ent.nome, ent.coords, ent.portasAtendimento)
                : new CEO(ent.id, ent.nome, ent.coords, ent.qtdFusoes);
            const conteudo = caixaObj.obterElementoPopup();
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
            tempDiv.appendChild(criarBotaoExcluir('Excluir Cabo', () => excluirCabo(ent.id)));
            return tempDiv;
        }
    }
});

conectarStoreAoRenderer(store, renderer);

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

async function excluirCaixa(id) {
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

    try {
        await NetworkRepository.removerNo(id);
        map.closePopup();
        store.remove('nos', id);
        redeGraph.removeNode(portaInternaDaCaixa(caixa));
        redeGraph.removeNode(id);
    } catch (erro) {
        console.error('Erro ao excluir caixa:', erro);
        alert(`Não foi possível excluir ${caixa.nome}: ${erro.message}`);
    }
}

async function excluirCabo(id) {
    const cabo = store.get('cabos', id);
    if (!cabo) return;
    if (!confirm(`Excluir o cabo ${cabo.nome}? Isso não pode ser desfeito.`)) return;

    try {
        await NetworkRepository.removerCabo(id);
        map.closePopup();
        if (caboEmNavegacaoId === id) navegador.parar();
        store.remove('cabos', id);
        // Só desliga as caixas no grafo se nenhum outro cabo liga as duas.
        const outroCaboIgual = store.all('cabos').some(c =>
            (c.origemId === cabo.origemId && c.destinoId === cabo.destinoId) ||
            (c.origemId === cabo.destinoId && c.destinoId === cabo.origemId));
        if (!outroCaboIgual) redeGraph.disconnect(cabo.origemId, cabo.destinoId);
    } catch (erro) {
        console.error('Erro ao excluir cabo:', erro);
        alert(`Não foi possível excluir ${cabo.nome}: ${erro.message}`);
    }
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

async function carregarRedeDoBanco() {
    console.log("A sincronizar dados com o Firebase Firestore...");
    try {
        const dadosRede = await NetworkRepository.carregarRede?.() || { nos: [], cabos: [] };
        
        const nosSalvos = dadosRede.nos || await NetworkRepository.carregarNos?.() || [];
        nosSalvos.forEach(dados => {
            if (dados.tipo === 'CTO') {
                const portaIn = `spl:${dados.nome}:in`;
                redeGraph.connect(dados.id, portaIn, 'interno', 0);
            } else {
                const portaFusao = `ceo:${dados.nome}:bandeja:1`;
                redeGraph.connect(dados.id, portaFusao, 'fusao', 0.1);
            }
            store.upsert('nos', dados);
        });

        const cabosSalvos = dadosRede.cabos || await NetworkRepository.carregarCabos?.() || [];
        cabosSalvos.forEach(caboData => {
            redeGraph.connect(caboData.origemId, caboData.destinoId, `cabo_${caboData.capacidadeFo}fo`, caboData.perdaDb);
            store.upsert('cabos', caboData);
        });

        console.log(`Rede carregada com sucesso: ${nosSalvos.length} caixas e ${cabosSalvos.length} cabos.`);
    } catch (e) {
        console.error("Erro ao carregar rede do banco:", e);
    }
}

const menuManager = new MenuManager(
    async (dadosCaixa) => {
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

            if (novoNo.tipo === 'CTO') {
                const portaIn = `spl:${novoNo.nome}:in`;
                redeGraph.connect(novoNo.id, portaIn, 'interno', 0);
            } else {
                const portaFusao = `ceo:${novoNo.nome}:bandeja:1`;
                redeGraph.connect(novoNo.id, portaFusao, 'fusao', 0.1);
            }

            store.upsert('nos', novoNo);
            await NetworkRepository.salvarNo(novoNo);
        } catch (erroValidacao) {
            alert(erroValidacao.message);
            console.error(erroValidacao);
        }
    },
    async (dadosCabo) => {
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

        let distanciaTotalMetros = 0;
        for (let i = 0; i < rotaCompleta.length - 1; i++) {
            const p1 = L.latLng(rotaCompleta[i]);
            const p2 = L.latLng(rotaCompleta[i + 1]);
            distanciaTotalMetros += p1.distanceTo(p2);
        }

        // **[ATUALIZADO]** Utilizando o AttenuationEngine para calcular perda e orçamento exato do cabo
        const tipoSplitterConfig = dadosCabo.capacidadeFo > 8 ? '1:16' : '1:8';
        const resultadoOrcamento = attenuationEngine.calcularOrcamentoPotencia(
            [{ comprimento: distanciaTotalMetros }],
            { wavelength: 1310, numFusoes: 2, tipoSplitter: tipoSplitterConfig }
        );

        const caboId = crypto.randomUUID();
        const novoCabo = {
            id: caboId,
            nome: dadosCabo.nome,
            capacidadeFo: dadosCabo.capacidadeFo,
            origemId: origem.caixa.id,
            destinoId: destino.caixa.id,
            rota: rotaCompleta,
            metragem: distanciaTotalMetros,
            perdaDb: resultadoOrcamento.perdaTotalDb,
            status: 'planejado'
        };

        store.upsert('cabos', novoCabo);
        await NetworkRepository.salvarCabo(novoCabo);

        redeGraph.connect(origem.caixa.id, destino.caixa.id, `cabo_${dadosCabo.capacidadeFo}fo`, resultadoOrcamento.perdaTotalDb);

        limparEstadoFibra();
        menuManager.limparModo();
    }
);

map.on('click', (e) => {
    if (menuManager.modoAtivo === 'CAIXAS') {
        menuManager.abrirModalCaixa(e.latlng.lat, e.latlng.lng);
    } else if (menuManager.modoAtivo === 'FIBRAS' && trancandoFibraAtivo) {
        pontosIntermediarios.push(e.latlng);
        atualizarLinhaTemporaria();
    }
});

function tratarCliqueElemento(caixa, marker) {
    if (menuManager.modoAtivo !== 'FIBRAS') return;

    if (!origemFibra) {
        origemFibra = { caixa, marker };
        trancandoFibraAtivo = true;
        pontosIntermediarios = [];
        alert(`Origem definida: ${caixa.nome}. Clique nas esquinas/ruas para contornar e depois clique na caixa de destino.`);
    } else {
        if (origemFibra.caixa.id === caixa.id) {
            alert('Você não pode conectar uma caixa a ela mesma.');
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
    trancandoFibraAtivo = false;
    origemFibra = null;
    pontosIntermediarios = [];
    if (linhaTemporaria) {
        map.removeLayer(linhaTemporaria);
        linhaTemporaria = null;
    }
    window.caixaDestinoPendente = null;
}

carregarRedeDoBanco();
window.redeGraph = redeGraph;