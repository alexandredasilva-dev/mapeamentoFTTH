// public/services/auth.js
// Login com conta Google. Quem pode ver e editar a rede é decidido pelas
// regras do Firestore (coleção "autorizados"), não por este arquivo.
import {
    GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
    onAuthStateChanged, signOut
} from './firebase-sdk.js';
import { auth } from './firebaseConfig.js';

const provedor = new GoogleAuthProvider();
provedor.setCustomParameters({ prompt: 'select_account' });

// Conclui um login feito por redirecionamento (quando o popup foi bloqueado).
getRedirectResult(auth).catch((erro) => console.warn('Login por redirecionamento falhou:', erro.code));

export function observarUsuario(callback) {
    return onAuthStateChanged(auth, callback);
}

export async function entrarComGoogle() {
    try {
        await signInWithPopup(auth, provedor);
    } catch (erro) {
        // Alguns navegadores de celular bloqueiam o popup: tenta pela página inteira.
        if (erro.code === 'auth/popup-blocked' || erro.code === 'auth/operation-not-supported-in-this-environment') {
            await signInWithRedirect(auth, provedor);
            return;
        }
        if (erro.code === 'auth/popup-closed-by-user' || erro.code === 'auth/cancelled-popup-request') return;
        throw erro;
    }
}

export function sair() {
    return signOut(auth);
}
