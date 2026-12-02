# Mapeador FTTH

Aplicativo web instalável (PWA) para **mapear e navegar por redes de fibra óptica (FTTH) em campo**: caixas, cabos e o trajeto da fibra no mapa, com sincronização em tempo real entre a equipe e navegação guiada por voz até o ponto do problema.

Nasceu da rotina de técnico de campo: saber onde passa cada cabo, qual caixa atende cada rua e chegar rápido ao local de uma ruptura, direto do celular.

<!-- Capturas de tela: salve as imagens em docs/ e troque os caminhos abaixo -->
<!--
<p align="center">
  <img src="docs/mapa.png" width="250" alt="Mapa com caixas e cabos">
  <img src="docs/navegacao.gif" width="250" alt="Navegação pela fibra com voz">
  <img src="docs/edicao.png" width="250" alt="Edição de uma CTO">
</p>
-->

## Funcionalidades

- **Mapa da rede** (Leaflet): caixas CTO e CEO, cabos traçados ponto a ponto e metragem calculada.
- **Cálculo de atenuação**: perda do cabo por comprimento de onda (1310/1550 nm), fusões, conectores e splitters.
- **Navegação pela fibra**: segue o trajeto do cabo em tela cheia, com GPS, bússola, mapa girando na direção do movimento e instruções por voz.
- **Edição em campo**: criar, editar e excluir caixas e cabos; busca de endereço.
- **Tempo real**: os dados ficam no Firestore e aparecem para toda a equipe na hora.
- **Acesso restrito**: login com Google; só entra quem tem o e-mail liberado (regras do Firestore).
- **App instalável**: PWA com ícone, tela cheia e tela que não apaga durante a navegação.

## Tecnologias

JavaScript (ES modules, sem framework) · Leaflet + leaflet-rotate · Firebase (Authentication, Firestore, Hosting) · PWA (Service Worker, Web App Manifest) · APIs do navegador: Geolocation, DeviceOrientation, Speech Synthesis, Screen Wake Lock · Node.js + Express (servidor local / container).

## Arquitetura

O código separa as regras do domínio da interface e da infraestrutura:

```
public/
├── domain/       # Regras da rede: grafo de nós e cabos, atenuação, estado
├── caixas/       # Tipos de caixa (CTO, CEO)
├── navigation/   # Geometria da rota, navegador da fibra, voz, bússola
├── map/          # Desenho no mapa (Leaflet)
├── interface/    # Menus, busca de endereço, tela de acesso
├── services/     # Firebase: autenticação e repositório da rede
├── main.js       # Ponto de entrada
└── sw.js         # Service Worker (PWA)
firestore.rules   # Quem pode ler e gravar
server.js         # Servidor Express para rodar localmente ou em container
```

## Como rodar

Pré-requisito: Node.js 18 ou superior.

```bash
npm install
npm start
```

Abra `http://localhost:8080`. O login e os dados usam um projeto Firebase; para publicar o seu, siga [PUBLICAR.md](PUBLICAR.md).

## Segurança

- A configuração web do Firebase (`apiKey` etc.) é pública por natureza; quem protege os dados são as **regras do Firestore** ([firestore.rules](firestore.rules)): conta Google com e-mail verificado e presente na lista `autorizados`.
- A lista de liberados só é alterada pelo console do Firebase, nunca pelo app.
- Cabeçalhos de segurança no Hosting (`nosniff`, `Referrer-Policy`, `Permissions-Policy`).

## Próximos passos

- Testes automatizados para o domínio (atenuação e geometria da rota).
- Modo offline com fila de alterações para áreas sem sinal.

## Autor

**Alexandre da Silva** — desenvolvedor JavaScript/Node.js, estudante de Análise e Desenvolvimento de Sistemas (UNIFOR).
[LinkedIn](https://www.linkedin.com/in/alexandredasilva-dev)
