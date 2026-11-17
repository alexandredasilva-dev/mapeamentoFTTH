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
    podeAbrirPopup: () => menuManager.modoAtivo === 'NAVEGACAO',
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
    atualizarInstrucaoTracado();
}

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

// Sair do modo Fibra (ou trocar de modo) descarta o traçado pela metade.
menuManager.aoMudarModo((modo) => {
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