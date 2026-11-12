// public/navigation/geometria-rota.js
// Geometria pura da navegação: sem Leaflet, sem DOM. Trabalha num plano local
// em metros (projeção equiretangular centrada no início da rota), precisa o
// bastante para cabos de alguns quilômetros.

const METROS_POR_GRAU_LAT = 110540;
const METROS_POR_GRAU_LNG_EQUADOR = 111320;

/**
 * Prepara uma rota ([[lat, lng], ...]) para navegação.
 */
export function criarRota(pontos) {
    if (!Array.isArray(pontos) || pontos.length < 2) {
        throw new Error('A rota precisa de pelo menos dois pontos.');
    }

    const [lat0, lng0] = pontos[0];
    const kx = METROS_POR_GRAU_LNG_EQUADOR * Math.cos((lat0 * Math.PI) / 180);
    const ky = METROS_POR_GRAU_LAT;

    const paraXY = (lat, lng) => [(lng - lng0) * kx, (lat - lat0) * ky];
    const paraLatLng = (x, y) => [lat0 + y / ky, lng0 + x / kx];

    const xy = pontos.map(([lat, lng]) => paraXY(lat, lng));
    const acumulado = [0];
    for (let i = 1; i < xy.length; i++) {
        const dx = xy[i][0] - xy[i - 1][0];
        const dy = xy[i][1] - xy[i - 1][1];
        acumulado.push(acumulado[i - 1] + Math.hypot(dx, dy));
    }

    return {
        pontos,
        xy,
        acumulado,
        total: acumulado[acumulado.length - 1],
        paraXY,
        paraLatLng
    };
}

// Quando a fibra passa perto dela mesma (vai e volta na mesma rua), mais de um
// trecho fica "perto" do GPS. Entre os trechos com distância parecida, fica o
// que dá continuidade ao progresso anterior, para a posição não pular.
const TOLERANCIA_CONTINUIDADE_M = 15;

/**
 * Projeta uma posição GPS no ponto mais próximo da rota.
 * Retorna a distância até a fibra, o progresso (metros desde o início),
 * o índice do trecho e o ponto projetado em [lat, lng].
 */
export function projetarNaRota(rota, lat, lng, progressoAnterior = null) {
    const [px, py] = rota.paraXY(lat, lng);
    const candidatos = [];

    for (let i = 0; i < rota.xy.length - 1; i++) {
        const [ax, ay] = rota.xy[i];
        const [bx, by] = rota.xy[i + 1];
        const dx = bx - ax;
        const dy = by - ay;
        const comprimento2 = dx * dx + dy * dy;

        let t = comprimento2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / comprimento2;
        t = Math.max(0, Math.min(1, t));

        const qx = ax + t * dx;
        const qy = ay + t * dy;
        candidatos.push({
            segmento: i,
            distancia: Math.hypot(px - qx, py - qy),
            progresso: rota.acumulado[i] + t * Math.sqrt(comprimento2),
            qx,
            qy
        });
    }

    let melhor = candidatos.reduce((a, b) => (b.distancia < a.distancia ? b : a));

    if (progressoAnterior !== null) {
        const limite = melhor.distancia + TOLERANCIA_CONTINUIDADE_M;
        melhor = candidatos
            .filter((c) => c.distancia <= limite)
            .reduce((a, b) =>
                Math.abs(b.progresso - progressoAnterior) < Math.abs(a.progresso - progressoAnterior) ? b : a
            );
    }

    return {
        distancia: melhor.distancia,
        progresso: melhor.progresso,
        segmento: melhor.segmento,
        latlng: rota.paraLatLng(melhor.qx, melhor.qy)
    };
}

/**
 * Ângulo da virada em B ao ir de A para C, em graus (-180..180).
 * Positivo = esquerda, negativo = direita (x = leste, y = norte).
 */
function anguloVirada(a, b, c) {
    const rumo1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const rumo2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let graus = ((rumo2 - rumo1) * 180) / Math.PI;
    if (graus > 180) graus -= 360;
    if (graus <= -180) graus += 360;
    return graus;
}

/**
 * Próxima mudança de direção relevante à frente do progresso atual,
 * ou null se a fibra segue reta até o fim.
 */
export function proximaCurva(rota, progresso, anguloMinimo = 25) {
    for (let i = 1; i < rota.xy.length - 1; i++) {
        if (rota.acumulado[i] <= progresso) continue;
        const angulo = anguloVirada(rota.xy[i - 1], rota.xy[i], rota.xy[i + 1]);
        if (Math.abs(angulo) >= anguloMinimo) {
            return {
                indice: i,
                distancia: rota.acumulado[i] - progresso,
                lado: angulo > 0 ? 'esquerda' : 'direita',
                angulo: Math.abs(angulo)
            };
        }
    }
    return null;
}

export function formatarDistancia(metros) {
    if (metros < 1000) return `${Math.round(metros)} m`;
    return `${(metros / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * Rumo (graus a partir do norte, sentido horário) do trecho `indice` da rota,
 * no sentido da navegação.
 */
export function rumoDoTrecho(rota, indice) {
    const i = Math.max(0, Math.min(indice, rota.xy.length - 2));
    const [ax, ay] = rota.xy[i];
    const [bx, by] = rota.xy[i + 1];
    return normalizarGraus((Math.atan2(bx - ax, by - ay) * 180) / Math.PI);
}

/** Rumo de um ponto a outro, os dois em [lat, lng], usando o plano da rota. */
export function rumoEntre(rota, de, para) {
    const [ax, ay] = rota.paraXY(de[0], de[1]);
    const [bx, by] = rota.paraXY(para[0], para[1]);
    return normalizarGraus((Math.atan2(bx - ax, by - ay) * 180) / Math.PI);
}

export function normalizarGraus(graus) {
    return ((graus % 360) + 360) % 360;
}

/** Menor diferença entre dois rumos, com sinal (-180..180). */
export function diferencaGraus(a, b) {
    return ((b - a + 540) % 360) - 180;
}

/**
 * Transforma uma curva de proximaCurva() em instrução: texto e rotação da
 * seta (0 = em frente, positivo = direita).
 */
export function descreverManobra(curva) {
    if (!curva) return { texto: 'Siga em frente', rotacao: 0 };
    const sinal = curva.lado === 'direita' ? 1 : -1;
    if (curva.angulo >= 135) return { texto: 'Faça o retorno', rotacao: 180 };
    if (curva.angulo < 45) {
        return { texto: `Vire levemente à ${curva.lado}`, rotacao: sinal * 45 };
    }
    return { texto: `Vire à ${curva.lado}`, rotacao: sinal * 90 };
}

/** Distância para ser falada: arredonda para não soar "137 metros". */
export function distanciaFalada(metros) {
    if (metros >= 1000) {
        return `${(metros / 1000).toFixed(1).replace('.', ',').replace(',0', '')} quilômetros`;
    }
    const arredondado = metros >= 100 ? Math.round(metros / 50) * 50 : Math.max(10, Math.round(metros / 10) * 10);
    return `${arredondado} metros`;
}
