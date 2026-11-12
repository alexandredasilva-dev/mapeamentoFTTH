// public/domain/no.js
export const TipoNo = Object.freeze({ 
  OLT: 'OLT', 
  CEO: 'CEO', 
  CTO: 'CTO',
  POSTE: 'POSTE' 
});

export function criarNo({ tipo, nome, lat, lng, atributos = {} }) {
  if (!nome?.trim()) {
    throw new Error('O nome do nó é obrigatório.');
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error('Coordenadas geográficas inválidas.');
  }
  if (!Object.values(TipoNo).includes(tipo)) {
    throw new Error(`Tipo de nó inválido: ${tipo}`);
  }

  return {
    id: crypto.randomUUID(), // Substitui o antigo Date.now() para evitar colisões
    tipo, 
    nome: nome.trim(),
    coords: [lat, lng],
    ...atributos,
    criadoEm: Date.now(),
    rev: 1
  };
}