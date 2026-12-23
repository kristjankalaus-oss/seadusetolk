FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs ./
COPY public ./public
COPY data ./data

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3456

EXPOSE 3456

CMD ["node", "server.mjs"]
