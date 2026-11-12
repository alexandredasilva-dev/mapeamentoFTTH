// public/domain/store.js
export class NetworkStore {
  #col = { 
    nos: new Map(), 
    cabos: new Map(), 
    fusoes: new Map(), 
    splitters: new Map() 
  };
  #subs = new Set();

  get(col, id) { 
    return this.#col[col]?.get(id); 
  }

  all(col) { 
    return this.#col[col]?.values() ? [...this.#col[col].values()] : []; 
  }

  upsert(col, ent) {
    if (!this.#col[col]) throw new Error(`Coleção inválida: ${col}`);
    const op = this.#col[col].has(ent.id) ? 'update' : 'add';
    const congelada = Object.freeze({ ...ent }); // Garante imutabilidade de domínio
    this.#col[col].set(ent.id, congelada);
    this.#emit({ col, op, id: ent.id, ent: congelada });
  }

  remove(col, id) {
    const ent = this.#col[col]?.get(id);
    if (!ent) return;
    this.#col[col].delete(id);
    this.#emit({ col, op: 'remove', id, ent });
  }

  subscribe(fn) { 
    this.#subs.add(fn); 
    return () => this.#subs.delete(fn); // Devolve função de limpeza (unsubscribe)
  }

  #emit(e) { 
    for (const fn of this.#subs) fn(e); 
  }
}