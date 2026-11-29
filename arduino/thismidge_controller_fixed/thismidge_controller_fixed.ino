/*
  Two-wheel controller / Arduino Uno R3 or classic Nano (ATmega328P)
  Encoder: Autonics E40S6-200-3-T-24, through optocoupler outputs.

  Wheel 1: A -> D2, B -> D5, Z -> D4 (unused)
  Wheel 2: A -> D3, B -> D6, Z -> D7 (unused)
  Optional zero button: D8 <-> GND (normally open)
  Optocoupler output-side GND -> Arduino GND
  Never connect the encoder's 24 V signals directly to Arduino pins.

  Serial: 115200 baud, one CSV line every 20 ms:
    wheel1Degrees,wheel2Degrees\n
  Example: 126.00,-45.90
  Angles accumulate beyond +/-360 degrees. Z does not reset them.
  Power-on / board reset / zero button sets both angles to zero.
  This sketch sends serial data to Unity; it is not USB HID firmware.
*/

#include <util/atomic.h>

#if !defined(__AVR_ATmega328P__)
#error "Select Arduino Uno R3 or classic Nano (ATmega328P)."
#endif

const uint8_t WHEEL1_A = 2;
const uint8_t WHEEL1_B = 5;
const uint8_t WHEEL1_Z = 4;
const uint8_t WHEEL2_A = 3;
const uint8_t WHEEL2_B = 6;
const uint8_t WHEEL2_Z = 7;
const uint8_t ZERO_BUTTON = 8;

const long ENCODER_PPR = 200;
// CHANGE on A counts both rising and falling edges: 200 * 2 = 400.
const long COUNTS_PER_REVOLUTION = ENCODER_PPR * 2L;
static_assert(3600L % COUNTS_PER_REVOLUTION == 0, "Encoder resolution must divide 3600.");
const long TENTHS_PER_COUNT = 3600L / COUNTS_PER_REVOLUTION;

// Change a direction to -1 if that wheel turns the wrong way in your game.
const int8_t WHEEL1_DIRECTION = 1;
const int8_t WHEEL2_DIRECTION = 1;

const unsigned long SERIAL_BAUD = 115200;
const unsigned long SEND_INTERVAL_MS = 20;
const unsigned long DEBOUNCE_MS = 50;

volatile long wheel1Count = 0;
volatile long wheel2Count = 0;

bool lastRawButton = HIGH;
bool stableButton = HIGH;
unsigned long buttonChangedAt = 0;
unsigned long lastSentAt = 0;

void handleWheel1();
void handleWheel2();
void sendAngles();
void printAngle(long count, int8_t direction);
bool updateZeroButton(unsigned long now);

void setup() {
  pinMode(WHEEL1_A, INPUT_PULLUP);
  pinMode(WHEEL1_B, INPUT_PULLUP);
  pinMode(WHEEL1_Z, INPUT_PULLUP);
  pinMode(WHEEL2_A, INPUT_PULLUP);
  pinMode(WHEEL2_B, INPUT_PULLUP);
  pinMode(WHEEL2_Z, INPUT_PULLUP);
  pinMode(ZERO_BUTTON, INPUT_PULLUP);

  Serial.begin(SERIAL_BAUD);
  // Start counting after sending the initial reference.
  Serial.println(F("0.00,0.00"));
  attachInterrupt(digitalPinToInterrupt(WHEEL1_A), handleWheel1, CHANGE);
  attachInterrupt(digitalPinToInterrupt(WHEEL2_A), handleWheel2, CHANGE);
  lastSentAt = millis();
}

void loop() {
  const unsigned long now = millis();
  const bool zeroed = updateZeroButton(now);

  if (zeroed || now - lastSentAt >= SEND_INTERVAL_MS) {
    lastSentAt = now;
    if (zeroed) {
      Serial.println(F("0.00,0.00"));
    } else {
      sendAngles();
    }
  }
}

bool updateZeroButton(unsigned long now) {
  const bool rawButton = digitalRead(ZERO_BUTTON);
  if (rawButton != lastRawButton) {
    lastRawButton = rawButton;
    buttonChangedAt = now;
  }

  // Keep the raw reading and debounced state separate.
  if (now - buttonChangedAt >= DEBOUNCE_MS && rawButton != stableButton) {
    stableButton = rawButton;
    if (stableButton == LOW) {
      ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
        wheel1Count = 0;
        wheel2Count = 0;
      }
      return true;
    }
  }
  return false;
}

void printAngle(long count, int8_t direction) {
  int64_t tenths = static_cast<int64_t>(count) * TENTHS_PER_COUNT * direction;
  if (tenths < 0) {
    Serial.print('-');
    tenths = -tenths;
  }
  Serial.print(static_cast<unsigned long>(tenths / 10));
  Serial.print('.');
  Serial.print(static_cast<char>('0' + tenths % 10));
  Serial.print('0');
}

void sendAngles() {
  long count1;
  long count2;
  // A 32-bit long cannot be read atomically on this 8-bit MCU.
  ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
    count1 = wheel1Count;
    count2 = wheel2Count;
  }

  printAngle(count1, WHEEL1_DIRECTION);
  Serial.print(',');
  printAngle(count2, WHEEL2_DIRECTION);
  Serial.println();
}

void handleWheel1() {
  if (digitalRead(WHEEL1_A) == digitalRead(WHEEL1_B)) {
    --wheel1Count;
  } else {
    ++wheel1Count;
  }
}

void handleWheel2() {
  if (digitalRead(WHEEL2_A) == digitalRead(WHEEL2_B)) {
    --wheel2Count;
  } else {
    ++wheel2Count;
  }
}
