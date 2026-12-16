# 핸들 연결 전시 게임

이 폴더에서 아래 명령을 실행한 뒤 Chrome 또는 Edge에서 [게임 열기](http://localhost:8000/index.html)를 선택하세요.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Arduino IDE에서 [핸들 펌웨어](arduino/thismidge_controller_fixed/thismidge_controller_fixed.ino)를 업로드하고 시리얼 모니터를 닫으세요. 게임의 **휠 연결 → Arduino 연결**에서 USB 포트를 선택하세요. 왼쪽과 오른쪽 핸들을 각각 돌려 해당 각도가 변하는지 확인하세요. 양쪽을 바깥으로 돌리면 전진하고 안쪽으로 돌리면 후진합니다.

- `index.html`은 게임의 시작 페이지입니다. 같은 위치의 장면·전환 HTML을 불러옵니다.
- `assets/`에는 공통 코드·폰트·오디오가, `scenes/`에는 장면별 미디어가 있습니다.
- Raspberry Pi의 외부 버튼을 사용하는 경우 [키오스크 버튼 설치 안내](kiosk/docs/kiosk-buttons.md)를 따르세요.
