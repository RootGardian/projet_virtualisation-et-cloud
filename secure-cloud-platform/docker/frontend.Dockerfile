# Stage 1: Build React application
FROM node:20-alpine AS builder

WORKDIR /app

COPY app/frontend/package*.json ./
RUN npm install

COPY app/frontend/ .
RUN npm run build

# Stage 2: Serve with Nginx
FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY app/frontend/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

