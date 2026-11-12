// public/services/NetworkRepository.js
import { collection, doc, setDoc, deleteDoc, getDocs, onSnapshot, serverTimestamp } from './firebase-sdk.js';

export class RepositoryError extends Error {
  constructor(codigo, mensagem, causa) {
    super(mensagem);
    this.name = 'RepositoryError';
    this.codigo = codigo; // 'VALIDACAO' | 'LEITURA' | 'ESCRITA'
    this.cause = causa;
  }
}

const semUndefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const ehCoord = (c) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite);

const noConverter = {
  toFirestore(no) {
    if (!ehCoord(no.coords)) throw new RepositoryError('VALIDACAO', `Nó ${no.id}: coords inválidas`);
    const { coords, ...resto } = no;
    const [lat, lng] = coords;
    return semUndefined({ ...resto, lat, lng });
  },
  fromFirestore(snap, opcoes) {
    const { lat, lng, ...resto } = snap.data(opcoes);
    return { ...resto, coords: [lat, lng] };
  }
};

const caboConverter = {
  toFirestore(cabo) {
    if (!Array.isArray(cabo.rota) || cabo.rota.length < 2 || !cabo.rota.every(ehCoord)) {
      throw new RepositoryError('VALIDACAO', `Cabo ${cabo.id}: rota inválida`);
    }
    return semUndefined({ ...cabo, rota: cabo.rota.map(([lat, lng]) => ({ lat, lng })) });
  },
  fromFirestore(snap, opcoes) {
    const d = snap.data(opcoes);
    return { ...d, rota: d.rota.map(({ lat, lng }) => [lat, lng]) };
  }
};

const CONVERSORES = { nos: noConverter, cabos: caboConverter };

export function criarNetworkRepository(db, redeId, { usuarioId = null } = {}) {
  const colRef = (nome) => collection(db, 'redes', redeId, nome).withConverter(CONVERSORES[nome]);
  const docRef = (nome, id) => doc(db, 'redes', redeId, nome, String(id)).withConverter(CONVERSORES[nome]);

  const salvar = (nome) => async (ent) => {
    try {
      const payload = { ...ent, rev: (ent.rev ?? 0) + 1, updatedAt: serverTimestamp(), updatedBy: usuarioId };
      await setDoc(docRef(nome, ent.id), payload);
    } catch (e) {
      throw e instanceof RepositoryError ? e : new RepositoryError('ESCRITA', `Falha ao salvar em ${nome}`, e);
    }
  };

  const remover = (nome) => async (id) => {
    try {
      await deleteDoc(docRef(nome, id));
    } catch (e) {
      throw new RepositoryError('ESCRITA', `Falha ao remover de ${nome}`, e);
    }
  };

  const carregar = async (nome) => {
    try {
      const snap = await getDocs(colRef(nome));
      return snap.docs.map((d) => d.data());
    } catch (e) {
      throw new RepositoryError('LEITURA', `Falha ao carregar ${nome}`, e);
    }
  };

  return {
    salvarNo: salvar('nos'),
    salvarCabo: salvar('cabos'),
    removerNo: remover('nos'),
    removerCabo: remover('cabos'),
    async carregarRede() {
      const [nos, cabos] = await Promise.all([carregar('nos'), carregar('cabos')]);
      return { nos, cabos };
    },
    observarRede({ onChange, onError }) {
      const unsubs = Object.keys(CONVERSORES).map((nome) =>
        onSnapshot(colRef(nome), { includeMetadataChanges: true }, (snap) => {
          for (const ch of snap.docChanges({ includeMetadataChanges: true })) {
            onChange({
              col: nome,
              op: ch.type === 'added' ? 'add' : ch.type === 'modified' ? 'update' : 'remove',
              ent: ch.doc.data(),
              pendente: ch.doc.metadata.hasPendingWrites
            });
          }
        }, (e) => onError?.(new RepositoryError('LEITURA', `Listener de ${nome} falhou`, e)))
      );
      return () => unsubs.forEach((u) => u());
    }
  };
}
// Adicionar no final de public/services/NetworkRepository.js
export const NetworkRepository = {
  async carregarNos() {
    const dbInst = window.dbInstance || null; // ou use a instância global se preferir
    // Se preferir manter simples, compatibilizamos via fábrica no main.js
  }
};