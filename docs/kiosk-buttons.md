# Pi 4 외부 버튼 설치

`buttons.py`를 라즈베리파이에 복사합니다. `index.html`은 수정하지 않습니다.

## 배선

배선할 때 Pi 전원을 분리합니다. 순간 누름 NO 스위치를 사용합니다.

| 기능 | 실제 핀 번호 | BCM 번호 | 동작 |
| --- | --- | --- | --- |
| 정상 종료 | 11 | 17 | 3초 누르기 |
| 새로고침 | 13 | 27 | 누르기 |
| 정상 재부팅 | 15 | 22 | 3초 누르기 |
| 공통 GND | 9 | — | 세 버튼의 반대쪽 공통 연결 |

내부 풀업을 사용하므로 버튼에 3.3V/5V 전원을 연결하지 않습니다.
부팅할 때 이미 눌려 있는 버튼은 한 번 놓은 뒤에 활성화됩니다.

네 번째 비상 리셋은 일반 GPIO가 아닌 `GLOBAL_EN`–GND에 연결하는 하드웨어 버튼입니다.
Python은 이 버튼을 처리하지 않습니다. 정확한 보드 패드를 확인한 뒤 배선해야 하며,
실행 중 누르면 정상 종료 없이 리셋되어 파일이 손상될 수 있습니다.
`--dry-run`도 이 하드웨어 버튼에는 영향을 주지 않습니다.

## 설치 및 확인

Raspberry Pi OS에서 필요한 패키지를 설치합니다.

```sh
sudo apt update
sudo apt install python3-gpiozero python3-lgpio wtype xdotool
```

`buttons.py`를 저장한 폴더로 이동합니다. `--dry-run` 배선 테스트는
Pi Connect 원격 셸이나 SSH에서도 가능합니다.
실제 새로고침은 데스크톱 터미널이나 데스크톱 자동 실행에서 실행하는 것이 가장 간단합니다.
원격 셸에서도 같은 사용자 계정의 Wayland 소켓이 하나라면 자동으로 찾아 연결합니다.
소켓이 여러 개라면 임의로 고르지 않고 `WAYLAND_DISPLAY`를 지정하라는 오류를 출력합니다.

```sh
python3 buttons.py --dry-run
```

세 버튼 모두 누르면 `PRESSED`, 놓으면 `RELEASED`와 실제 핀 번호가 표시됩니다.
11번/15번은 짧게 눌렀을 때 종료·재부팅 명령이 실행되지 않으며,
3초 누르면 해당 명령이 한 번만 표시되어야 합니다.
13번은 누르면 화면 세션 없이도 `Refresh detected` 테스트 메시지가 표시됩니다.
테스트 모드는 실제 키 입력·종료·재부팅 명령을 실행하지 않습니다.
`Ctrl+C`로 종료합니다.

11번/15번을 눌러도 `PRESSED`가 전혀 없으면 실제 핀 번호, GND 배선,
스위치 접점을 확인하세요. 다른 버튼이 동작한다고 모든 버튼의 배선이
정상이라는 뜻은 아닙니다.

실제로 작동시키려면 다음을 실행합니다. GPIO 접근 권한이 있는 데스크톱 사용자로
실행하고, Python 명령 앞에 `sudo`를 붙이지 않습니다.

```sh
python3 buttons.py
```

새로고침은 **현재 포커스된 창**에 F5를 보냅니다. Chromium 키오스크가 활성화된 상태에서
누르세요. 현재 페이지를 다시 불러오므로 `index.html`로 돌아가는 기능과는 다릅니다.
Wayland에서는 wtype, X11에서는 xdotool을 사용합니다. Wayland compositor가 가상 키보드
프로토콜을 지원해야 하며 Raspberry Pi OS의 labwc에서는 사용할 수 있습니다.

### `No desktop session` 오류가 나면

기존 프로세스를 `Ctrl+C`로 종료하고 Pi의 `buttons.py`를 최신 파일로 교체합니다.
같은 데스크톱 사용자로 아래를 실행합니다.

```sh
cd ~/Desktop
python3 buttons.py
```

Wayland 소켓을 찾으면 버튼을 누를 때 `Detected Wayland display` 로그가 나옵니다.
Chromium 창을 활성화한 뒤 물리 13번 버튼을 누르세요.
`Missing program: wtype`가 나오면 `sudo apt install wtype`로 설치합니다.

자동 탐색이 안 되면 아래 출력으로 데스크톱 세션과 소켓 이름을 확인합니다.

```sh
loginctl list-sessions
ls -l "/run/user/$(id -u)"/wayland-*
```

X11 원격 셸은 `DISPLAY`와 필요한 경우 `XAUTHORITY`를 해당 데스크톱에 맞춰 지정해야 하므로,
Pi 바탕화면 터미널에서 실행하는 방법을 권장합니다.

## 종료 버튼에서 비밀번호를 요구하지 않도록 설정

`setup_button_poweroff.sh`를 Pi에 복사하고, `buttons.py`를 실행하는
데스크톱 사용자로 파일이 있는 폴더에서 한 번 실행합니다.

```sh
sh setup_button_poweroff.sh
```

설치 과정에서 관리자 비밀번호가 한 번 필요할 수 있습니다.
이후 물리 11번 종료 버튼은 비밀번호 없이 정상 종료 명령을 실행합니다.
설치 스크립트 자체는 Pi를 종료하지 않습니다.

이 설정은 해당 사용자에게 **`/usr/bin/systemctl --no-ask-password poweroff`만**
암호 없이 허용합니다. 재부팅이나 다른 관리자 명령의 권한은 바꾸지 않습니다.
원래 설정으로 되돌리려면 설치한 전용 파일만 제거합니다.

```sh
sudo rm "/etc/sudoers.d/zz-kiosk-poweroff-$(id -u)"
```

`buttons.py`에는 이미 암호 창을 띄우지 않는 `sudo -n` 처리가 있습니다.
실제 암호 없는 실행 허용은 Python 코드가 아닌 Pi의 sudo 설정에서 수행해야 합니다.
아래는 재부팅까지 함께 허용하고 싶을 때의 수동 설정입니다.

### 수동 설정: 종료와 재부팅 둘 다 허용

종료·재부팅은 `sudo -n /usr/bin/systemctl --no-ask-password poweroff` 또는 `reboot`를
실행합니다. 기존 sudo 설정이 허용하면 별도 설정 없이 작동합니다.
로그에 암호가 필요하다는 오류가 나면 다음으로 전용 sudo 규칙을 편집합니다.

```sh
sudo visudo -f /etc/sudoers.d/kiosk-buttons
```

아래의 `YOUR_USER`를 Pi에서 `whoami`로 확인한 **실제 데스크톱 사용자명**으로 바꿉니다.

```sudoers
YOUR_USER ALL=(root) NOPASSWD: /usr/bin/systemctl --no-ask-password poweroff, /usr/bin/systemctl --no-ask-password reboot
```

GPIO 권한 오류가 나면 `groups`로 `gpio` 그룹 소속인지 확인하고, 필요하면 다음을 실행한 뒤
로그아웃/로그인합니다.

```sh
sudo usermod -aG gpio "$(whoami)"
```

## 부팅 시 실행: Wayland / labwc

먼저 데스크톱 터미널에서 `echo "$XDG_SESSION_TYPE"`으로 `wayland`인지 확인합니다.
아래는 labwc 기준이며 X11 세션의 자동 실행 설정과는 다릅니다.

`buttons.py`를 `~/buttons.py`에 저장했다고 가정합니다.

```sh
mkdir -p ~/.config/labwc
nano ~/.config/labwc/autostart
```

기존 키오스크 실행 설정을 그대로 두고, 아래 줄을 **한 번만** 추가합니다.
기존 파일이 없다면 시스템 labwc autostart 설정을 확인하여 기존 데스크톱/키오스크
시작 동작을 보존한 뒤 사용자 파일을 만드세요.

```sh
/usr/bin/python3 "$HOME/buttons.py" >> "$HOME/buttons.log" 2>&1 &
```

테스트로 켜둔 Python을 `Ctrl+C`로 종료한 뒤 재부팅하여 확인합니다.
같은 스크립트를 systemd 서비스와 데스크톱 autostart 양쪽에 중복 등록하지 마세요.
실행 기록은 `~/buttons.log`에 남습니다.

## 참고

- GPIO Zero Button: https://gpiozero.readthedocs.io/en/stable/api_input.html#button
- wtype: https://github.com/atx/wtype
- labwc: https://labwc.github.io/getting-started.html
- sudo NOPASSWD: https://github.com/sudo-project/sudo/blob/main/docs/sudoers.man.in
