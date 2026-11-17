// public/sw.js
// Service worker: deixa o app abrir sem sinal.
// - Arquivos do próprio app: rede primeiro (pega a versão nova logo após
//   publicar), cache como reserva quando não há internet.
// - Bibliotecas de CDN com versão fixa: cache primeiro (nunca mudam).
// - Mapa (OpenStreetMap): guarda os pedaços já vistos, com limite.
// - Firebase/Google: não mexe (o Firestore tem o próprio cache offline).

const VERSAO = 'v2';
const CACHE_APP = `app-${VERSAO}`;
const CACHE_CDN = `cdn-${VERSAO}`;
const CACHE_MAPA = 'mapa-v1';
const LIMITE_PEDACOS_MAPA = 1500;

const ARQUIVOS_APP = [
    './',
    './index.html',
    './main.js',
    './manifest.webmanifest',
    './icons/icone-192.png',
    './caixas/Caixa.js',
    './caixas/CTO.js',
    './caixas/CEO.js',
    './domain/NetworkGraph.js',
    './domain/attenuation-engine.js',
    './domain/no.js',
    './domain/store.js',
    './interface/MenuManager.js',
    './interface/TelaAcesso.js',
    './interface/BuscaEndereco.js',
    './map/leaflet-renderer.js',
    './navigation/FiberNavigator.js',
    './navigation/geometria-rota.js',
    './navigation/VozNavegacao.js',
    './navigation/TelaAcesa.js',
    './navigation/Bussola.js',
    './services/NetworkRepository.js',
    './services/firebase-sdk.js',
    './services/firebaseConfig.js',
    './services/auth.js'
];

const CDN_FIXOS = [
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
    'https://unpkg.com/leaflet-rotate@0.2.8/dist/leaflet-rotate-src.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js'
];

self.addEventListener('install', (evento) => {
    evento.waitUntil((async () => {
        const app = await caches.open(CACHE_APP);
        await app.addAll(ARQUIVOS_APP);
        const cdn = await caches.open(CACHE_CDN);
        // Um CDN fora do ar não pode impedir a instalação.
        await Promise.allSettled(CDN_FIXOS.map((url) => cdn.add(url)));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (evento) => {
    evento.waitUntil((async () => {
        const manter = new Set([CACHE_APP, CACHE_CDN, CACHE_MAPA]);
        for (const nome of await caches.keys()) {
            if (!manter.has(nome)) await caches.delete(nome);
        }
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (evento) => {
    const req = evento.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    if (url.origin === self.location.origin) {
        // /__/auth é o login do Firebase Hosting: sempre direto da rede.
        if (url.pathname.startsWith('/__/')) return;
        evento.respondWith(redePrimeiro(req));
        return;
    }
    if (url.hostname.endsWith('tile.openstreetmap.org')) {
        evento.respondWith(pedacoDoMapa(req));
        return;
    }
    if (CDN_FIXOS.includes(req.url)) {
        evento.respondWith(cachePrimeiro(req));
    }
    // Todo o resto (Firestore, login do Google) segue normal.
});

async function redePrimeiro(req) {
    const cache = await caches.open(CACHE_APP);
    try {
        const resposta = await fetch(req);
        if (resposta.ok) cache.put(req, resposta.clone());
        return resposta;
    } catch {
        const guardada = await cache.match(req, { ignoreSearch: true });
        if (guardada) return guardada;
        if (req.mode === 'navigate') return cache.match('./index.html');
        throw new Error('Sem internet e sem cópia guardada.');
    }
}

async function cachePrimeiro(req) {
    const cache = await caches.open(CACHE_CDN);
    const guardada = await cache.match(req);
    if (guardada) return guardada;
    const resposta = await fetch(req);
    // <script>/<link> sem crossorigin chegam "opacas": guarda assim mesmo.
    if (resposta.ok || resposta.type === 'opaque') cache.put(req, resposta.clone());
    return resposta;
}

async function pedacoDoMapa(req) {
    const cache = await caches.open(CACHE_MAPA);
    try {
        const resposta = await fetch(req);
        if (resposta.ok) {
            await cache.put(req, resposta.clone());
            limitarCacheMapa(cache);
        }
        return resposta;
    } catch {
        const guardada = await cache.match(req);
        if (guardada) return guardada;
        return new Response('', { status: 504 });
    }
}

let limpando = false;
async function limitarCacheMapa(cache) {
    if (limpando) return;
    limpando = true;
    try {
        const chaves = await cache.keys();
        const excesso = chaves.length - LIMITE_PEDACOS_MAPA;
        // Apaga os mais antigos (a ordem das chaves é a de inclusão).
        for (let i = 0; i < excesso; i++) await cache.delete(chaves[i]);
    } finally {
        limpando = false;
    }
}
