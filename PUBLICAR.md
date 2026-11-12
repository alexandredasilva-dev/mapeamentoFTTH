# Publicar o Mapeador FTTH

Passo a passo para colocar o sistema no ar no Firebase Hosting, com login e
acesso só para quem for liberado. Faça na ordem: o passo 3 (regras) precisa
vir junto ou antes de mandar o link para alguém.

## 1. Ligar o login com Google (uma vez)

1. Abra o [console do Firebase](https://console.firebase.google.com/) → projeto **fx-ftth-mapper**.
2. **Authentication** → **Primeiros passos** (se aparecer) → aba **Método de login**.
3. Ative **Google**, escolha o e-mail de suporte e salve.

4. Libere o endereço do site no login do Google (senão aparece
   `Erro 400: redirect_uri_mismatch`):
   1. Abra <https://console.cloud.google.com/apis/credentials?project=fx-ftth-mapper>.
   2. Em **IDs do cliente OAuth 2.0**, abra **Web client (auto created by Google Service)**.
   3. Em **Origens JavaScript autorizadas**, adicione `https://fx-ftth-mapper.web.app`.
   4. Em **URIs de redirecionamento autorizados**, adicione
      `https://fx-ftth-mapper.web.app/__/auth/handler`.
   5. Salve e espere alguns minutos.

   Se um dia usar outro domínio (ex.: domínio próprio), repita com ele.

## 2. Liberar quem pode usar

1. No console, **Firestore Database** → **Iniciar coleção**.
2. ID da coleção: `autorizados`.
3. ID do documento: o **e-mail Google** da pessoa, exatamente como é (ex.: `fulano@gmail.com`).
4. Pode deixar um campo qualquer, como `nome` = `Fulano`. Salve.
5. Repita para cada pessoa (comece pelo seu e-mail).

Para tirar o acesso de alguém, apague o documento com o e-mail dela.

## 3. Instalar a ferramenta do Firebase e entrar (uma vez)

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

## 4. Publicar regras e site

Na pasta do projeto:

```bash
firebase deploy --only firestore:rules,hosting
```

No fim aparece o endereço, normalmente `https://fx-ftth-mapper.web.app`.
Esse é o link para mandar.

Para publicar uma versão nova depois, rode o mesmo comando.

## 5. No celular

1. Abra o link no Chrome (Android) ou no Safari (iPhone) e entre com a conta Google liberada.
2. Instale como app:
   - **Android (Chrome):** menu ⋮ → **Adicionar à tela inicial** / **Instalar app**.
   - **iPhone (Safari):** botão de compartilhar → **Adicionar à Tela de Início**.
3. Abra pelo ícone novo: o app ocupa a tela toda, como um aplicativo normal.

## Se algo der errado

- **"Acesso ainda não liberado"**: o e-mail mostrado na tela não está em `autorizados`
  (confira letras e pontos) ou as regras do passo 4 não foram publicadas.
- **Login abre e fecha sem entrar**: confira se o Google está ativo no passo 1.
- **Sem sinal**: o app abre com o mapa e a rede que já foram vistos. O que for
  cadastrado fica no celular e sobe sozinho quando a internet voltar
  (a bolinha no botão da conta fica vermelha enquanto isso).
