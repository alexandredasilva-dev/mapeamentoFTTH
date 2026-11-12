import {
    initializeApp, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getAuth
} from './firebase-sdk.js';

// Publicado no Firebase Hosting, o login usa o próprio domínio do site
// (/__/auth). Isso evita a falha de login por bloqueio de cookies de
// terceiros no Safari e no Chrome. Fora dele (localhost), usa o padrão.
const noFirebaseHosting = /\.(web\.app|firebaseapp\.com)$/.test(location.hostname);

const firebaseConfig = {
    apiKey: "AIzaSyB2FWOIxLQerC9IuIo16xvS5hVPsGY-s6Q",
    authDomain: noFirebaseHosting ? location.host : "fx-ftth-mapper.firebaseapp.com",
    projectId: "fx-ftth-mapper",
    storageBucket: "fx-ftth-mapper.firebasestorage.app",
    messagingSenderId: "792640460900",
    appId: "1:792640460900:web:e7eb4ebf0f72eabc6ba771",
    measurementId: "G-SDPEEH66J4"
};

const app = initializeApp(firebaseConfig);

// Cache no próprio celular: o mapa abre sem sinal e o que for cadastrado
// offline fica guardado e sobe sozinho quando a internet voltar.
export const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const auth = getAuth(app);