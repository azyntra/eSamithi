# Security headers for esamithi.com (the public website). In an .inc file so
# every location that sets its own Cache-Control can include it again:
# add_header in a location replaces the inherited set.
#
# script-src allows inline scripts: the site is static (no user content is
# ever rendered), and the small per-page scripts Astro inlines, plus the motion
# setting that must run before first paint, would otherwise need a hash list
# rebuilt on every release. If Umami is turned on (PUBLIC_UMAMI_SRC), add its
# origin to script-src and connect-src here.
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
