# Security headers for the member website (m.esamithi.com, and /iphone/ on
# the testbed). docs/MEMBER-PWA-REQUIREMENTS.md §2.2, §9. An .inc file so every
# location that sets its own Cache-Control can include it again (add_header in
# a location replaces the inherited set).
#   connect-src data: blob:  — a picked photo / the card image is read with fetch() before upload or sharing
#   style-src 'unsafe-inline' — react-native-web injects its styles at run time
#   camera / microphone (self) — the Secretary's photos and recordings (W3)
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' data: blob:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "same-origin" always;
add_header Permissions-Policy "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" always;
