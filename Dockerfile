FROM caddy:2-alpine
COPY frontend/ui-preview/index.html /srv/preview/index.html
COPY frontend/ui-preview/preview-theme.js /srv/preview/preview-theme.js
COPY frontend/ui-preview/Caddyfile /etc/caddy/Caddyfile
COPY frontend/lidya-button-art-v2.css /srv/preview/lidya-button-art-v2.css
COPY frontend/games-art-v23.css /srv/preview/games-art-v23.css
COPY frontend/profile-fit-v24.css /srv/preview/profile-fit-v24.css
COPY frontend/explore-fit-v25.css /srv/preview/explore-fit-v25.css
COPY frontend/messages-fit-v26.css /srv/preview/messages-fit-v26.css
COPY frontend/admin-fit-v27.css /srv/preview/admin-fit-v27.css
COPY frontend/family-fit-v28.css /srv/preview/family-fit-v28.css
COPY frontend/room-fit-v29.css /srv/preview/room-fit-v29.css
COPY frontend/shop-fit-v210.css /srv/preview/shop-fit-v210.css
COPY frontend/vip-fit-v211.css /srv/preview/vip-fit-v211.css
COPY frontend/nobility-fit-v212.css /srv/preview/nobility-fit-v212.css
COPY frontend/collection-fit-v213.css /srv/preview/collection-fit-v213.css
COPY frontend/submenus-fit-v214.css /srv/preview/submenus-fit-v214.css
COPY frontend/assets/lidya-button-art-v2 /srv/preview/assets/lidya-button-art-v2
COPY frontend/assets/lidya-games-art-v23 /srv/preview/assets/lidya-games-art-v23
COPY frontend/assets/lidya-games-cards-v220 /srv/preview/assets/lidya-games-cards-v220
EXPOSE 80
