#!/usr/bin/env bash
# ─────────────────────────────────────────────────────
# geeksFile — One-shot Oracle Cloud ARM deploy script
# Run on a fresh Ubuntu 22.04+ ARM64 instance:
#   curl -sL <raw-url>/deploy/deploy.sh | bash
# ─────────────────────────────────────────────────────
set -euo pipefail

REPO="https://github.com/shhuubb/geeksClan_PS5.git"   # ← adjust if different
APP_DIR="$HOME/geeksClan_PS5"
DOMAIN="geeksfile-def.shhuuubh.dev"

echo "══════════════════════════════════════════"
echo "  geeksFile — Oracle Cloud Deploy"
echo "══════════════════════════════════════════"

# ── 1. System packages ──────────────────────────────
echo "[1/6] Installing system packages..."
sudo apt-get update -qq
sudo apt-get install -y -qq python3 python3-venv python3-dev \
    nginx lsof git curl build-essential > /dev/null 2>&1
echo "  ✓ System packages ready"

# ── 2. Install uv ───────────────────────────────────
echo "[2/6] Installing uv..."
if ! command -v uv &> /dev/null; then
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$PATH"
    # Make permanent
    grep -qxF 'export PATH="$HOME/.local/bin:$PATH"' ~/.bashrc || \
        echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
fi
echo "  ✓ uv $(uv --version)"

# ── 3. Clone repo ───────────────────────────────────
echo "[3/6] Cloning repository..."
if [ -d "$APP_DIR" ]; then
    echo "  → Directory exists, pulling latest..."
    cd "$APP_DIR" && git pull --ff-only
else
    git clone "$REPO" "$APP_DIR"
    cd "$APP_DIR"
fi
echo "  ✓ Repository ready"

# ── 4. Python venv + deps ───────────────────────────
echo "[4/6] Installing Python dependencies..."
cd "$APP_DIR"
uv sync
echo "  ✓ Dependencies installed"

# ── 5. nginx reverse proxy ──────────────────────────
echo "[5/6] Configuring nginx..."
sudo cp "$APP_DIR/deploy/nginx.conf" "/etc/nginx/sites-available/$DOMAIN"
sudo ln -sf "/etc/nginx/sites-available/$DOMAIN" "/etc/nginx/sites-enabled/$DOMAIN"
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
echo "  ✓ nginx configured for $DOMAIN"

# ── 6. systemd service ──────────────────────────────
echo "[6/6] Setting up systemd service..."
sudo cp "$APP_DIR/deploy/geeksfile.service" /etc/systemd/system/geeksfile.service
sudo systemctl daemon-reload
sudo systemctl enable geeksfile
sudo systemctl start geeksfile
echo "  ✓ geeksfile service started"

# ── 7. Firewall (Oracle iptables) ───────────────────
echo "Opening firewall ports 80, 443..."
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save 2>/dev/null || true
echo "  ✓ Firewall updated"

# ── Done ─────────────────────────────────────────────
echo ""
echo "══════════════════════════════════════════"
echo "  ✓ geeksFile deployed!"
echo ""
echo "  Next steps:"
echo "  1. In Oracle Cloud Console → Networking → VCN"
echo "     → Security List → Add Ingress Rule:"
echo "     Source CIDR: 0.0.0.0/0  Port: 80  Protocol: TCP"
echo "     Source CIDR: 0.0.0.0/0  Port: 443 Protocol: TCP"
echo ""
echo "  2. Add DNS A record:"
echo "     $DOMAIN → $(curl -s ifconfig.me)"
echo ""
echo "  3. (Optional) Free HTTPS with Let's Encrypt:"
echo "     sudo apt install certbot python3-certbot-nginx"
echo "     sudo certbot --nginx -d $DOMAIN"
echo ""
echo "  Logs:  journalctl -u geeksfile -f"
echo "  Check: curl http://$DOMAIN"
echo "══════════════════════════════════════════"
