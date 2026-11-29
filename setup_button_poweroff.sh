#!/bin/sh
# Run once on the Raspberry Pi as the same desktop user that runs buttons.py.
# Grants password-free access only to the exact normal shutdown command.
set -eu

if [ "$(uname -s)" != Linux ]; then
    echo 'Run this script on the Raspberry Pi, not on the Mac.' >&2
    exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
    button_user=$(id -un)
    exec sudo -- sh "$0" "$button_user"
fi

button_user=${1:-${SUDO_USER:-}}
case "$button_user" in
    ''|root|*[!a-zA-Z0-9_-]*)
        echo 'Run this script from the Pi desktop user account with: sh setup_button_poweroff.sh' >&2
        exit 1
        ;;
esac
button_uid=$(id -u "$button_user")
if [ "$button_uid" -eq 0 ]; then
    echo 'The desktop user must not be root.' >&2
    exit 1
fi

if [ ! -x /usr/bin/systemctl ] || [ ! -d /etc/sudoers.d ]; then
    echo 'systemctl or /etc/sudoers.d is missing. No settings were changed.' >&2
    exit 1
fi
button_visudo=$(command -v visudo || true)
if [ -z "$button_visudo" ] && [ -x /usr/sbin/visudo ]; then
    button_visudo=/usr/sbin/visudo
fi
if [ -z "$button_visudo" ]; then
    echo 'visudo is missing. Install sudo first. No settings were changed.' >&2
    exit 1
fi

button_rule=/etc/sudoers.d/zz-kiosk-poweroff-$button_uid
if [ -L "$button_rule" ] || [ -d "$button_rule" ]; then
    echo "Unexpected existing path: $button_rule. No settings were changed." >&2
    exit 1
fi
button_temp=$(mktemp /etc/sudoers.d/.kiosk-poweroff.XXXXXX)
trap 'rm -f "$button_temp"' EXIT
trap 'exit 1' HUP INT TERM
printf '%s ALL=(root) NOPASSWD: /usr/bin/systemctl --no-ask-password poweroff\n' \
    "$button_user" > "$button_temp"
chown root:root "$button_temp"
chmod 0440 "$button_temp"
"$button_visudo" -cf "$button_temp"
mv -f "$button_temp" "$button_rule"

echo "Installed password-free normal shutdown for $button_user."
echo 'No shutdown was performed. Reboot permissions were not changed.'
echo 'Run buttons.py as your desktop user, without sudo.'
