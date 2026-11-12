# Usar imagem oficial do Node.js
FROM node:18-alpine

# Definir pasta de trabalho dentro do container
WORKDIR /app

# Copiar arquivos de dependências
COPY package*.json ./

# Instalar dependências (se houver package.json)
RUN npm install --production || true

# Copiar todo o código-fonte
COPY . .

# Expor a porta padrão da aplicação (ajuste se seu servidor usar outra porta, ex: 3000)
EXPOSE 8080

# Comando para rodar a aplicação
CMD ["npm", "start"]