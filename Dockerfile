FROM ubuntu:24.04
WORKDIR /app
COPY package*.json ./
RUN apt-get update && apt-get install -y nodejs npm
RUN npm install
RUN npx playwright install --with-deps chromium
COPY . .
EXPOSE 3000
CMD ["npm", "start"]
