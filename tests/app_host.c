// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
/* PC test of the SOFT TNC app (softtnc/softtnc.c): the app itself, with the system it calls stubbed.
 *
 *   python3 tests/app_host.py [REC.s16]
 *
 * The scenes run on the DAC's output (the converter's registers are words here), or with --wire on the receive-audio wire.
 *
 * The IO feature's stream is done as app/io.c does it: blocks of 32 samples written into the app's ring in an "interrupt",
 * wrapping; the app's tick runs every 240 samples (10 ms). What it asserts:
 *  - enter: the receiver listens on the APRS frequency, the wire streams into a ring, the cable session is claimed;
 *  - five APRS beacons as Bell 202 audio at 24 kHz with noise, cut to the wire's 10 bits: five KISS frames on the cable
 *    (FEND, port 0, the frame with FEND and FESC escaped, FEND), each the frame sent, and five on the screen's list;
 *  - MENU sets REG_2B bits 10, 9, 8 and MENU again puts the register back;
 *  - UP goes to the VFO's frequency, digits type one (145500: 145.500 MHz), a frequency outside 130-520 MHz is refused, EXIT
 *    while typing drops the digits and keeps the app open; the choice is saved and the next opening listens there;
 *  - transmit: a KISS frame from the PC is refused unless the source is VFO; on VFO it goes out once as Bell 202 on the
 *    one-tone generator with its monitor off (the levels written decode back to the frame with its FCS), TXDELAY from
 *    the host sets the flags before it, it waits while flags are heard (DCD), RADIO_TxRefusal stops it, and afterwards
 *    the receiver listens again with the filters as chosen and still decodes;
 *  - Bluetooth: the service is found as a phone asks for it, packets come out as notifications, commands are taken, a full queue
 *    drops whole frames, the phone transmits only after 0 (each opening
 *    anew), nothing is put together over lost bytes, and everything is as it was after V/M and after EXIT;
 *  - leave: the stream stopped, the pin and the cable given back, REG_2B as it was, the receiver back on its VFO.
 * With REC.s16 (raw 16-bit mono at 24 kHz, e.g. a track of the WA8LMF TNC test CD) it also counts the KISS frames from it. */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define DAC_HOST                     /* the registers of the DAC input are words here */
#include <stdint.h>
#include <stdbool.h>
static volatile uint32_t r_adc, r_mux = 0x73u << 24 | 5u, r_con1 = 0x266E739Cu, r_pll = 1u << 18 | 3u, r_wla4 = 1u << 6, r_wla25 = 1u;
static uint8_t r_p33 = 0x41;
#define DAC_ADC   r_adc
#define DAC_MUX   r_mux
#define DAC_CON1  r_con1
#define DAC_PLL   r_pll
#define DAC_WLA4  r_wla4
#define DAC_WLA25 r_wla25
#define DAC_CLOCK clock_n                /* the clock counts the wire's samples */
static uint32_t clock_n;
#define DAC_P33()    r_p33
#define DAC_P33_SET(v) (r_p33 = (v))
static bool no_mem;
static void *app_malloc(size_t n) { return no_mem ? 0 : malloc(n); }
#define malloc app_malloc
#include "../softtnc/softtnc.c"
#undef malloc
#include "app/scratch.h"

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static int fails;
#define CHECK(c, ...) do { if (!(c)) { printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); fails++; } } while (0)

/* ------------------------------------------------------------------ the system, stubbed */
static uint16_t reg2b = 0x0011u;
static uint32_t probe_listen_f;
Vfo_t gVfo;
static uint8_t store[APPDATA_MAX];
static uint32_t store_n, store_key, saves;
static bool probing, pin_claimed, streaming, serial_claimed;
static bool stalled;                 /* the sampling stopped by itself; only a new analog_stream brings it back */
static uint32_t drop_blocks;         /* blocks that never reach the ring */
static uint32_t miss_every, miss_run; /* every so many samples, miss_run of them never sampled (the clock goes on) */
static bool held;                    /* the main loop is busy elsewhere: no ticks */
static int16_t *ring_p;
static uint32_t ring_cap, ring_w;
static uint8_t cable[1 << 20];
static uint32_t cable_n;

void ST7735S_FillRect(uint8_t x, uint8_t y, uint8_t w, uint8_t h, uint16_t color) { (void)x; (void)y; (void)w; (void)h; (void)color; }
void UI_TitleBar(const char *title, const char *right) { (void)title; (void)right; }
uint8_t UI_PrintPadded(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t width) { (void)str; (void)x; (void)y; (void)fg; (void)bg; (void)width; return 0; }
uint8_t UI_PrintString(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale) { (void)str; (void)x; (void)y; (void)fg; (void)bg; (void)scale; return 0; }
uint16_t THEME_DrawColor(unsigned role) { return (uint16_t)role; }
char *APPS_PutInt(char *b, int v) { return b + sprintf(b, "%d", v); }
char *APPS_FormatMhz(char *b, uint32_t f) { return b + sprintf(b, "%u.%03u", f / 100000u, (f / 100u) % 1000u); }
uint32_t APP_AprsFrequency(void) { return 0; }
uint16_t BK4819_ReadRegister(uint8_t r) { return r == 0x2B ? reg2b : 0; }

/* transmit: the levels the app keys (REG_71 per bit) are kept; each bit moves the clock 1/1200 s */
static bool transmitting, tone_monitor, tone_on;
static const char *tx_refuse;
static uint8_t tx_lv[1 << 16];
static uint32_t tx_n, tx_count;
static uint16_t reg2b_tx;
static Vfo_t tx_vfo;                  /* gVfo while the radio was keyed, and while it was asked */
static uint32_t asked_f, end_f, probe_vfo_f;
void BK4819_WriteRegister(uint8_t r, uint16_t v)
{
	if (r == 0x2B)
		reg2b = v;
	if (r == 0x71 && transmitting && tone_on && tx_n < sizeof tx_lv) {
		tx_lv[tx_n++] = v == (uint16_t)((1200u * 1032444u + 50000u) / 100000u);
		clock_n += WIRE_RATE / 1200u;
	}
}
const char *RADIO_TxRefusal(void) { asked_f = gVfo.freq; return tx_refuse; }
bool RADIO_StartTx(void)
{
	if (tx_refuse)
		return false;
	transmitting = true;
	probing = false;                  /* as radio.c: the probe ends */
	reg2b_tx = reg2b;
	tx_vfo = gVfo;
	tx_count++;
	return true;
}
bool RADIO_TxTone(uint8_t code, bool monitor) { tone_monitor = monitor; tone_on = transmitting && code == 17; return tone_on; }
void RADIO_TxToneOff(void) { tone_on = false; }
void RADIO_EndTx(void) { transmitting = tone_on = false; end_f = gVfo.freq; }
void SYSTEM_WatchdogClear(void) {}
void RADIO_ProbeBegin(void) { probing = true; probe_vfo_f = gVfo.freq; }
void RADIO_ProbeListen(uint32_t f) { probe_listen_f = f; reg2b = 0x0011u; }   /* as a retune would: the filters as the radio has them */
void RADIO_ProbeEnd(void) { probing = false; probe_listen_f = 0; }
void *APP_Malloc(size_t n) { return malloc(n); }

static bool io_claim(uint8_t pin, uint8_t mode) { pin_claimed = pin == PIN_WIRE && mode == IO_MODE_IN; return pin_claimed; }
static bool io_read(uint8_t pin) { (void)pin; return false; }
static bool io_write(uint8_t pin, bool high) { (void)pin; (void)high; return false; }
static void io_release(uint8_t pin) { (void)pin; pin_claimed = false; }
static bool io_stream(uint8_t pin, uint16_t rate, int16_t *ring, uint32_t n)
{
	if (pin != PIN_WIRE || rate != WIRE_RATE || n < WIRE_BLOCK || streaming)
		return false;
	ring_p = ring;
	ring_cap = n;
	ring_w = 0;
	stalled = false;
	streaming = true;
	return true;
}
static int16_t io_aread(uint8_t pin) { (void)pin; return 0; }
static void io_stop(void) { streaming = false; ring_p = 0; }
/* the DAC input: the firmware's wire driver calls the app's tap; the battery reading turns the converter back to PC6 */
BtLeStats_t gBtLe;
/* the phone: the controller's calls, a few packets a connection event */
#define HANDLE 0x0040u
enum { H_TO = 6, H_SAYS = 7, H_FROM = 9, H_CCCD = 10 };   /* as softtnc_ble.c's */
BtRaw_t gBtRaw;
static uint8_t scratch[SCRATCH_LEN], air[8][32], air_len[8], reply[32], phone[1 << 16];
static unsigned held_p, reply_n, notified;
static uint32_t phone_n;
static uint16_t want_lo, want_hi, want_lat, want_to;   /* the connection parameters asked for */
static bool advertising, linked, no_bt, old_from;
static uint32_t con_ms;              /* a connection event this often, two packets each (as measured with SSTV); 0: none by itself */
uint8_t *SCRATCH_Get(uint32_t *len) { *len = sizeof scratch; return scratch; }
bool BT_Raw(bool on)                 /* its start may turn channel 15's other sources on again: the DAC input has to come after it */
{
	if (no_bt)
		return false;
	static bool up;                  /* the stack runs, with a phone or without */
	if (on && !up) {
		r_p33 |= 1u;
		r_pll |= 1u << 18;
	}
	up = advertising = on;
	return true;
}
bool BT_LePoll(BT_LeReport_t *o) { (void)o; return false; }
uint8_t gMonBt;                      /* BLUETOOTH in the radio's menu */
static bool sys_link, sys_phone;     /* the system's serial link, and somebody on it */
static unsigned link_ends;
bool BT_IsConnected(void) { return sys_phone; }
void BT_Init(BT_ReceiveHandler_t h) { CHECK(!h && !s_m, "ended before the app's memory is taken"); sys_link = false; link_ends++; }
void SYSTEM_DelayMs(uint32_t ms) { (void)ms; }
static void event(const uint8_t *p, unsigned n) { if (gBtRaw.evt) gBtRaw.evt(p, (uint16_t)n); }
static void disconnected(void)
{
	const uint8_t e[6] = { 0x05, 4, 0, HANDLE, 0, 0x13 };
	linked = false;
	held_p = 0;
	event(e, 6);
}
int ll_hci_disconnect(uint16_t h, uint8_t why) { (void)why; CHECK(h == HANDLE, "handle"); disconnected(); return 0; }
int le_hci_send_acl_packet(const uint8_t *p, uint16_t n)
{
	CHECK(linked && held_p < 8 && n >= 8 && n <= 31 && p[2] == n - 4 && p[4] == n - 8 && (p[0] | p[1] << 8) == HANDLE, "ACL packet of %u", n);
	if (held_p < 8 && n <= 31) {
		memcpy(air[held_p], p, n);
		air_len[held_p++] = (uint8_t)n;
	}
	return 0;
}
static void con_event(unsigned most)
{
	unsigned k = held_p < most ? held_p : most;
	const uint8_t e[7] = { 0x13, 5, 1, HANDLE, 0, (uint8_t)k, 0 };
	if (!linked || !k)
		return;
	for (unsigned i = 0; i < k; i++) {
		const uint8_t *q = air[i] + 8;
		unsigned n = air_len[i] - 8u;
		if (air[i][6] == 4 && q[0] == 0x1B) {
			CHECK(q[1] == (old_from ? 8 : H_FROM) && n <= 23, "notification");
			notified++;
			memcpy(phone + phone_n, q + 3, n - 3u);
			phone_n += n - 3u;
		} else if (air[i][6] == 5 && q[0] == 0x12) {
			want_lo = q[4] | q[5] << 8; want_hi = q[6] | q[7] << 8; want_lat = q[8] | q[9] << 8; want_to = q[10] | q[11] << 8;
		} else {
			memcpy(reply, q, n);
			reply_n = n;
		}
	}
	held_p -= k;
	memmove(air[0], air[k], held_p * sizeof air[0]);
	memmove(air_len, air_len + k, held_p);
	event(e, 7);
}
static void to_radio(const uint8_t *d, unsigned n)   /* an ATT request, then the answer */
{
	uint8_t p[40] = { HANDLE, 0x20, (uint8_t)(n + 4u), 0, (uint8_t)n, 0, 4, 0 };
	memcpy(p + 8, d, n);
	reply_n = 0;
	gBtRaw.acl(p, (uint16_t)(n + 8u));
	BLE_Tick(false);
	con_event(8);
}
#define ASK(...) do { const uint8_t d_[] = { __VA_ARGS__ }; to_radio(d_, sizeof d_); } while (0)
#define SAYS(...) do { const uint8_t w_[] = { __VA_ARGS__ }; CHECK(reply_n == sizeof w_ && !memcmp(reply, w_, sizeof w_), "the answer: %u bytes, %02X %02X", reply_n, reply[0], reply[1]); } while (0)
static void phone_in(void)
{
	uint8_t e[21] = { 0x3E, 19, 0x01, 0, HANDLE, 0, 1, 0, 0, 0, 0, 0, 0, 0, 24, 0, 0, 0, 200, 0, 0 };   /* 30 ms */
	CHECK(advertising && !linked, "not to be found");
	advertising = false;
	linked = true;
	event(e, 21);
	BLE_Tick(false);
}
static void phone_frame(const uint8_t *f, unsigned n)   /* a data frame in pieces of 20 bytes, written without an answer */
{
	uint8_t k[2 * AX25_MAX_FRAME + 3], d[23] = { 0x52, H_TO, 0 };
	unsigned o = 0;
	k[o++] = 0xC0;
	k[o++] = 0;
	for (unsigned i = 0; i < n; i++)
		if (f[i] == 0xC0 || f[i] == 0xDB) {
			k[o++] = 0xDB;
			k[o++] = f[i] == 0xC0 ? 0xDC : 0xDD;
		} else
			k[o++] = f[i];
	k[o++] = 0xC0;
	for (unsigned at = 0; at < o; at += 20u) {
		unsigned m = o - at < 20u ? o - at : 20u;
		memcpy(d + 3, k + at, m);
		to_radio(d, m + 3u);
	}
}
static void ab(void)                   /* the other input: to the wire A/B is pressed twice */
{
	APP_USER.key(KEY_AB);
	if (s_note == AB_ASK)
		APP_USER.key(KEY_AB);
}
static unsigned keyed(const uint8_t *f, unsigned n)   /* how often it was in what went on the air since tx_n = 0 */
{
	Ax25Rx_t rx;
	unsigned got = 0;
	AX25_RxInit(&rx);
	for (uint32_t i = 0; i < tx_n; i++)
		got += AX25_RxBit(&rx, tx_lv[i]) == n && !memcmp(rx.buf, f, n);
	return got;
}
static void phone_kiss(const char *t)      /* a SetHardware command */
{
	uint8_t d[23] = { 0x12, H_TO, 0, 0xC0, 0x06 };
	unsigned n = (unsigned)strlen(t);
	memcpy(d + 5, t, n);
	d[5 + n] = 0xC0;
	to_radio(d, n + 6u);
	SAYS(0x13);
}
static WireTap_t wire_tap;
static bool dac_taken;               /* the FM radio has the DAC */
static uint32_t battery, battery_hold;   /* read every so many blocks, 0: never; samples it takes, put in by the system after it */
bool FMRX_BeepPrepare(void) { return !dac_taken; }
bool WIRE_Start(WireTap_t t)
{
	if (streaming || wire_tap)
		return false;
	wire_tap = t;
	r_adc = 0x0B5Au;
	stalled = false;
	return true;
}
void WIRE_Stop(void) { wire_tap = 0; }
static uint32_t wire_filled;
uint32_t WIRE_Filled(void) { return wire_filled; }
static bool dac_as_it_was(void)
{
	return !wire_tap && r_mux == (0x73u << 24 | 5u) && r_con1 == 0x266E739Cu && r_pll == (1u << 18 | 3u) && r_wla4 == 1u << 6
	       && r_wla25 == 1u && r_p33 == 0x41;
}
static bool runs(bool wired) { return wired ? pin_claimed && streaming && ring_cap == RING && dac_as_it_was() : wire_tap && !streaming && !pin_claimed; }
static const IoFeature_t io_table = { sizeof(IoFeature_t), IO_FEATURE_REV, io_claim, io_read, io_write, io_release, io_stream, io_aread, io_stop };

static bool se_claim(void) { serial_claimed = true; return true; }
static uint8_t host[4096];            /* what the PC sends, read by the app's tick */
static uint32_t host_n, host_r;
static uint16_t se_read(uint8_t *out, uint16_t max)
{
	uint16_t n = 0;
	while (serial_claimed && n < max && host_r < host_n)
		out[n++] = host[host_r++];
	return n;
}
static void host_kiss(uint8_t cmd, const uint8_t *d, unsigned n)
{
	host[host_n++] = FEND;
	host[host_n++] = cmd;
	for (unsigned i = 0; i < n; i++) {
		if (d[i] == FEND || d[i] == FESC) {
			host[host_n++] = FESC;
			host[host_n++] = d[i] == FEND ? TFEND : TFESC;
		} else
			host[host_n++] = d[i];
	}
	host[host_n++] = FEND;
}
static uint16_t se_write(const uint8_t *d, uint16_t len)
{
	if (!serial_claimed || cable_n + len > sizeof cable)
		return 0;
	memcpy(cable + cable_n, d, len);
	cable_n += len;
	return len;
}
static void se_release(void) { serial_claimed = false; }
static const SerialFeature_t se_table = { sizeof(SerialFeature_t), SERIAL_FEATURE_REV, se_claim, se_read, se_write, se_release };

static uint32_t st_load(uint32_t key, void *buf, uint32_t len)
{
	if (!store_n || key != store_key)
		return 0;
	if (len > store_n)
		len = store_n;                /* a shorter record: what there is (app/appdata.c) */
	memcpy(buf, store, len);
	return len;
}
static uint32_t st_save(uint32_t key, const void *buf, uint32_t len)
{
	if (len > sizeof store)
		return 0;
	memcpy(store, buf, len);
	store_n = len;
	store_key = key;
	saves++;
	return len;
}
/* revision 1 whatever the headers say: an app built with those of 1.0.28 (revision 2) has to keep its settings on an older system */
static const StorageFeature_t st_table = { .size = offsetof(StorageFeature_t, save) + sizeof(void (*)(void)), .rev = 1u, .load = st_load, .save = st_save };

/* the input feature: claims and edges as app/input.c gives them; a test pushes an edge with press() */
static uint32_t in_claimed;
static InputEdge_t in_q[8];
static uint8_t in_n;
static uint32_t in_held;
static uint32_t in_down(void) { return in_held; }
static uint8_t in_edges(InputEdge_t *out, uint8_t max)
{
	uint8_t n = in_n < max ? in_n : max;
	memcpy(out, in_q, n * sizeof *out);
	memmove(in_q, in_q + n, (in_n - n) * sizeof *out);
	in_n = (uint8_t)(in_n - n);
	return n;
}
static bool in_claim(uint32_t m) { if (in_claimed & m) return false; in_claimed |= m; return true; }
static void in_release(uint32_t m) { in_claimed &= ~m; }
static const InputFeature_t in_table = { sizeof(InputFeature_t), INPUT_FEATURE_REV, in_down, in_edges, in_claim, in_release };
static void press(uint8_t c)          /* a claimed key: down and up as edges, then a tick reads them */
{
	in_q[in_n++] = (InputEdge_t){ c, true, 0 };
	in_q[in_n++] = (InputEdge_t){ c, false, 0 };
	APP_USER.tick(false);
}

const void *SYS_Feature(uint16_t id, uint16_t min_rev)
{
	(void)min_rev;
	return id == SYS_FEATURE_IO ? (const void *)&io_table : id == SYS_FEATURE_SERIAL ? (const void *)&se_table
	     : id == SYS_FEATURE_STORE ? (min_rev <= st_table.rev ? (const void *)&st_table : 0) : id == SYS_FEATURE_INPUT ? (const void *)&in_table : 0;
}

static void type_khz(const char *digits)
{
	static const KEY_Code_t keys[10] = { KEY_0, KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6, KEY_7, KEY_8, KEY_9 };
	for (; *digits; digits++)
		APP_USER.key(keys[*digits - '0']);
}

/* ------------------------------------------------------------------ the wire and the tick */
static int16_t blk[WIRE_BLOCK];
static uint32_t blk_n, since_tick;

uint32_t SYSTEM_Raw(void) { return clock_n; }           /* the clock counts the wire's samples */
uint32_t SYSTEM_TicksPerSec(void) { return WIRE_RATE; }
uint32_t SYSTEM_Ms(void) { return (uint32_t)((uint64_t)clock_n * 1000u / WIRE_RATE); }

static uint32_t pause_n;             /* samples of a battery reading still to come */
static bool catches;                 /* 1.0.28: the last sample again for the missing ones, put in with the next */
static uint32_t owed;

static void sampled(int16_t x)       /* one conversion: put() of driver/wire.c */
{
	blk[blk_n++] = x;
	if (blk_n == WIRE_BLOCK) {
		bool lost = stalled || drop_blocks;
		if (drop_blocks)
			drop_blocks--;
		for (uint32_t i = 0; streaming && !lost && i < WIRE_BLOCK; i++) {
			ring_p[ring_w] = blk[i];
			if (++ring_w == ring_cap)
				ring_w = 0;
		}
		if (wire_tap && !lost) {     /* on PC6 nothing is soldered: 5 and -8000 would spoil a packet */
			static uint32_t n;
			bool dac = (r_adc >> 8 & 15u) == 15u;
			if (dac)
				CHECK((r_mux >> 24 & 0x7Fu) == 0x71u && !(r_pll & 1u << 18) && !(r_wla4 & 1u << 6) && !(r_p33 & 1u), "channel 15's sources");
			for (uint32_t i = 0; !dac && i < WIRE_BLOCK; i++)
				blk[i] = (int16_t)(i & 1u ? -8000 : 5);
			if (battery && !pause_n && ++n % battery == 0) {
				r_adc = 0x0B5Au;
				pause_n = battery_hold;
			}
			wire_tap(blk, WIRE_BLOCK);
		}
		blk_n = 0;
	}
}

/* one sample of audio (16 bits) as the wire gives it: 10 bits, (reading - 512) * 16; blocks into the ring, the tick every 10 ms */
static void wire(double x)
{
	int32_t r = (int32_t)lround(x / 64.0) + 512;
	static int16_t last;

	if (r < 0) r = 0;
	if (r > 1023) r = 1023;
	clock_n++;
	if (pause_n) {                       /* WIRE_Pause; at its end WIRE_Resume puts them all in at once */
		if (!--pause_n)
			for (uint32_t i = 0; i < battery_hold; i++) {
				pause_n = 1;             /* no new reading begins in it */
				sampled(last);
				pause_n = 0;
				wire_filled++;
			}
	} else if (!miss_every || (clock_n - 1u) % miss_every >= miss_run) {
		for (; owed; owed--) {
			wire_filled++;
			sampled(last);
		}
		sampled(last = (int16_t)((r - 512) * 16));
	} else
		owed += catches;
	if (con_ms && clock_n % (con_ms * (WIRE_RATE / 1000u)) == 0)
		con_event(2);
	if (++since_tick == WIRE_RATE / 100u) {
		since_tick = 0;
		if (!held)
			APP_USER.tick(false);
	}
}

static double gauss(void)
{
	double u = (rand() + 1.0) / (RAND_MAX + 2.0), v = (rand() + 1.0) / (RAND_MAX + 2.0);
	return sqrt(-2 * log(u)) * cos(2 * M_PI * v);
}

/* Bell 202 into the wire: a frame (len 0: flags only), then ms of noise */
static double p_ph, p_tb;
static const double P_AMP = 8000, P_SIGMA = 8000 / 1.41421356 / 5.62341325;   /* 15 dB */
static void noise_ms(unsigned ms)
{
	for (unsigned i = 0; i < WIRE_RATE / 1000u * ms; i++)
		wire(gauss() * P_SIGMA);
}
static void play(const uint8_t *f, unsigned len, unsigned pre, unsigned post)
{
	Ax25Tx_t t;
	int lv;

	AX25_TxStart(&t, f, len, pre, post);
	while ((lv = AX25_TxNext(&t)) >= 0)
		for (p_tb += WIRE_RATE / 1200.0; p_tb >= 1.0; p_tb -= 1.0) {
			wire(P_AMP * sin(p_ph) + gauss() * P_SIGMA);
			p_ph += 2 * M_PI * (lv ? 1200.0 : 2200.0) / WIRE_RATE;
		}
}

/* the KISS frames on the cable: how many, and whether each unescaped equals want (if given) */
static unsigned kiss_frames(const uint8_t *want, unsigned want_n, unsigned *matching)
{
	uint8_t f[AX25_MAX_FRAME + 8];
	unsigned frames = 0, n = 0;
	bool in = false, esc = false;

	*matching = 0;
	for (uint32_t i = 0; i < cable_n; i++) {
		uint8_t c = cable[i];
		if (c == FEND) {
			if (in && n > 1) {
				frames++;
				if (want && f[0] == 0x00 && n - 1 == want_n && !memcmp(f + 1, want, want_n))
					(*matching)++;
			}
			in = true;
			n = 0;
			continue;
		}
		if (!in || n >= sizeof f)
			continue;
		if (esc) {
			f[n++] = c == TFEND ? FEND : c == TFESC ? FESC : c;
			esc = false;
		} else if (c == FESC)
			esc = true;
		else
			f[n++] = c;
	}
	return frames;
}

/* the cable's audio blocks (the app's rec_sample) back to 8 kHz samples; returns how many, or -1 at a bad block */
static long adpcm_decode(const uint8_t *in, uint32_t n, int16_t *out, unsigned *blocks)
{
	long o = 0;
	uint8_t seq = 0;

	*blocks = 0;
	for (uint32_t at = 0; at + ABYTES <= n; at += ABYTES) {
		const uint8_t *b = in + at;
		int32_t pred = (int16_t)(b[3] | b[4] << 8);
		int idx = b[5];
		if (b[0] != 0x57 || b[1] != 0xAA || idx > 88 || (*blocks && b[2] != seq))
			return -1;
		seq = (uint8_t)(b[2] + 1);
		for (unsigned i = 0; i < ABLK; i++) {
			uint8_t nib = (uint8_t)((b[AHDR + i / 2] >> ((i & 1) * 4)) & 15);
			int32_t step = STEP[idx], delta = step >> 3;
			if (nib & 4) delta += step;
			if (nib & 2) delta += step >> 1;
			if (nib & 1) delta += step >> 2;
			pred += (nib & 8) ? -delta : delta;
			pred = pred < -32768 ? -32768 : pred > 32767 ? 32767 : pred;
			idx += MOVE[nib & 7];
			idx = idx < 0 ? 0 : idx > 88 ? 88 : idx;
			out[o++] = (int16_t)pred;
		}
		(*blocks)++;
	}
	return o;
}

int main(int argc, char **argv)
{
	uint8_t frame[AX25_MAX_FRAME];
	unsigned len, matching, lines = 0;
	Ax25Tx_t t;
	double ph = 0, t_bit = 0, spb = WIRE_RATE / 1200.0, amp = 8000, sigma = 8000 / sqrt(2) / pow(10, 15 / 20.0);

	bool wired = argc > 1 && !strcmp(argv[1], "--wire");

	if (wired) {                         /* as kept by an earlier opening */
		Keep_t k;
		memset(&k, 0, sizeof k);
		k.flat = 4;
		memcpy(store, &k, sizeof k);
		store_n = sizeof k;
		store_key = KEEP_KEY;
		argc--;
		argv++;
	}
	printf("input: %s\n", wired ? "the wire" : "the DAC's output");
	/* enter */
	APP_USER.enter();
	CHECK(probing && probe_listen_f == 14480000u, "listens on 144.800 (%u)", (unsigned)probe_listen_f);
	CHECK(s_wire == wired && runs(wired), "the input streams into the app's ring");
	CHECK(serial_claimed, "the cable is claimed");
	CHECK(!s_why, "runs: %s", s_why ? s_why : "");
	CHECK(in_claimed == INPUT_BIT(KEY_HASH), "# claimed, so the system's shortcuts do not take it");
	APP_USER.tick(true);

	/* five beacons; the information has a FEND and a FESC in it, so the escaping is tried */
	len = tnc_ax25_build_ui(frame, sizeof frame, "APZUV5", "OK1CDJ-7", "WIDE1-1",
	                        (const uint8_t *)"!5005.00N/01425.00E-TNC WIRE \xC0\xDB", 32);
	CHECK(len > 2, "frame built");
	for (unsigned i = 0; i < WIRE_RATE / 5u; i++)
		wire(gauss() * sigma);
	for (int c = 0; c < 5; c++) {
		int lv;
		AX25_TxStart(&t, frame, len, 30, 4);
		while ((lv = AX25_TxNext(&t)) >= 0) {
			double f = lv ? 1200.0 : 2200.0;
			for (t_bit += spb; t_bit >= 1.0; t_bit -= 1.0) {
				wire(amp * sin(ph) + gauss() * sigma);
				ph += 2 * M_PI * f / WIRE_RATE;
			}
		}
		for (unsigned i = 0; i < WIRE_RATE / 5u; i++)
			wire(gauss() * sigma);
	}
	unsigned frames = kiss_frames(frame, len - 2u, &matching);
	printf("beacons: %u KISS frames, %u as sent, %u heard\n", frames, matching, (unsigned)s_frames);
	CHECK(s_ovr == 0 && s_gap <= 11u, "diagnostics: %u overruns, longest gap %u ms with a tick every 10 ms", (unsigned)s_ovr, (unsigned)s_gap);
	CHECK(s_pk > 0, "the peak swing was not kept");
	CHECK(frames == 5 && matching == 5, "five KISS frames, each the frame sent");
	for (unsigned i = 0; i < LINES; i++)
		lines += s_m->line[i][0] != 0;
	CHECK(lines == 5 && !strncmp(s_m->line[0], "OK1CDJ-7>APZUV5,WIDE1", 21), "five on the list: %s", s_m->line[0]);
	CHECK(s_pp > 100u, "the wire's swing shown (%u)", s_pp);

	/* #: the wire's audio on the cable, 8 kHz 8 bits, no decoding; the beacons in it decode at 8 kHz; # again: KISS */
	{
		static Afsk_t d8;
		uint32_t before = cable_n, frames_before = s_frames, start;
		unsigned got = 0;

		press(KEY_HASH);
		CHECK(s_rec, "# (claimed, as an edge): recording");
		APP_USER.tick(true);
		start = cable_n;
		for (int c = 0; c < 3; c++) {
			int lv;
			AX25_TxStart(&t, frame, len, 30, 4);
			while ((lv = AX25_TxNext(&t)) >= 0) {
				double f = lv ? 1200.0 : 2200.0;
				for (t_bit += spb; t_bit >= 1.0; t_bit -= 1.0) {
					wire(amp * sin(ph) + gauss() * sigma);
					ph += 2 * M_PI * f / WIRE_RATE;
				}
			}
			for (unsigned i = 0; i < WIRE_RATE / 5u; i++)
				wire(gauss() * sigma);
		}
		CHECK(s_frames == frames_before, "no decoding while recording");
		static int16_t pcm[1 << 20];
		unsigned blocks;
		long np = adpcm_decode(cable + start, cable_n - start, pcm, &blocks);
		CHECK(np > 0, "the cable's audio blocks are well formed");
		AFSK_Init(&d8, 8000u);
		for (long i = 0; i < np; i++) {
			unsigned n = AFSK_Sample(&d8, pcm[i]);
			if (n == len - 2u && !memcmp(d8.ax.buf, frame, n))
				got++;
		}
		printf("recording: %u bytes, %u blocks, %.0f bytes a second, %u of 3 beacons decoded from it at 8 kHz\n",
		       (unsigned)(cable_n - before), blocks, (double)(cable_n - before) * 8000.0 / (np > 0 ? np : 1), got);
		CHECK(s_lost == 0, "no blocks lost");
		CHECK(got == 3, "the recorded audio holds the beacons");
		CHECK(s_rec_n == cable_n - before, "REC counts the bytes sent (%u)", (unsigned)s_rec_n);
		CHECK(s_ovr == 0, "no overruns while recording");
		press(KEY_HASH);
		CHECK(!s_rec, "#: KISS again");
		press(KEY_HASH);
		press(KEY_HASH);
		CHECK(!s_rec, "# twice: KISS");
		cable_n = 0;
	}

	/* MENU: filters off and back */
	APP_USER.key(KEY_MENU);
	CHECK(reg2b == (0x0011u | 0x0700u) && s_flat, "MENU: REG_2B %04X", reg2b);
	APP_USER.key(KEY_MENU);
	CHECK(reg2b == 0x0011u && !s_flat, "MENU again: REG_2B %04X", reg2b);

	/* frequencies: UP to the VFO, digits typed, a wrong one refused, EXIT while typing */
	gVfo.freq = 43350000u;
	APP_USER.key(KEY_UP);
	CHECK(probe_listen_f == 43350000u && s_keep.src == SRC_VFO, "UP: the VFO's 433.500 (%u)", (unsigned)probe_listen_f);
	APP_USER.key(KEY_MENU);
	type_khz("145500");
	CHECK(probe_listen_f == 14550000u && s_keep.src == SRC_TYPED, "typed 145.500 (%u)", (unsigned)probe_listen_f);
	CHECK(reg2b == (0x0011u | 0x0700u), "retuned with FLAT kept: REG_2B %04X", reg2b);
	type_khz("999999");
	CHECK(probe_listen_f == 14550000u && s_note, "999.999 refused, still on 145.500");
	type_khz("14");
	CHECK(APP_USER.key(KEY_ACT_EXIT) == APPS_STAY && !s_entry_n, "EXIT while typing: digits gone, app open");
	APP_USER.key(KEY_DOWN);
	CHECK(s_keep.src == SRC_VFO, "DOWN from TYPED: VFO");
	APP_USER.key(KEY_DOWN);
	APP_USER.key(KEY_DOWN);
	CHECK(s_keep.src == SRC_TYPED && probe_listen_f == 14550000u, "DOWN twice more: TYPED again (%u)", (unsigned)probe_listen_f);
	CHECK(saves >= 5u && store_n == sizeof(Keep_t), "the choice saved (%u saves)", (unsigned)saves);
	APP_USER.leave();
	CHECK(in_claimed == 0, "leave: # given back");
	reg2b = 0x0011u;
	APP_USER.enter();
	CHECK(probe_listen_f == 14550000u && s_flat && reg2b == (0x0011u | 0x0700u), "reopened: 145.500 FLAT (%u, %04X)",
	      (unsigned)probe_listen_f, reg2b);
	APP_USER.key(KEY_MENU);
	APP_USER.key(KEY_UP);                                    /* back to APRS for the recording */
	CHECK(probe_listen_f == 14480000u && s_keep.src == SRC_APRS, "UP from TYPED: APRS");

	/* transmit */
	{
		static const uint8_t txdelay[1] = { 30 }, slot[1] = { 5 };
		uint8_t out[AX25_MAX_FRAME];
		unsigned out_n, bits, heard_before;
		uint32_t start_ms, end_ms;
		Ax25Rx_t rx;
		Ax25Tx_t ref;

		out_n = tnc_ax25_build_ui(out, sizeof out, "APZUV5", "OK1CDJ-9", "WIDE2-1",
		                          (const uint8_t *)">TNC WIRE TX \xC0\xDB test", 20);
		CHECK(out_n > 2, "TX frame built");
		out_n -= 2u;                                         /* KISS carries it without the FCS */

		/* noise alone: DCD seldom */
		{
			bool was = false;
			unsigned ev = 0, ms = 0;
			for (unsigned i = 0; i < 6000; i++) {
				bool now;
				noise_ms(10);
				now = busy(SYSTEM_Ms());
				ev += now && !was;
				ms += now ? 10u : 0u;
				was = now;
			}
			printf("noise: DCD %u times in 60 s, busy %u ms\n", ev, ms);
			CHECK(ev <= 6 && ms <= 6000u, "DCD on noise %u times in 60 s, %u ms", ev, ms);
		}

		/* the source is APRS: refused */
		host_kiss(0x00, out, out_n);
		noise_ms(200);
		CHECK(tx_count == 0 && s_den == 1 && s_note && !strcmp(s_note, "CABLE TX: VFO ONLY"), "APRS source: refused (%s)",
		      s_note ? s_note : "");

		/* VFO, FLAT on, TXDELAY 300 ms, slot 50 ms */
		gVfo.freq = 14452000u;
		APP_USER.key(KEY_UP);
		CHECK(s_keep.src == SRC_VFO && probe_listen_f == 14452000u, "UP: VFO 144.520");
		APP_USER.key(KEY_MENU);
		CHECK(s_flat, "FLAT on");
		host_kiss(0x01, txdelay, 1);
		host_kiss(0x03, slot, 1);
		noise_ms(50);
		CHECK(s_txdelay == 300u && s_slot == 50u, "TXDELAY %u ms, SLOTTIME %u ms from the host", s_txdelay, s_slot);

		/* a packet on the channel while the frame waits: no transmission until a second after it */
		play(0, 0, 30, 0);                                   /* 200 ms of flags: DCD */
		host_kiss(0x00, out, out_n);
		noise_ms(20);
		host_kiss(0x01, txdelay, 1);                         /* a parameter while the frame waits: not into the frame */
		heard_before = s_frames;
		play(frame, len, 10, 4);
		end_ms = SYSTEM_Ms();
		CHECK(tx_count == 0 && s_qn, "busy channel: the frame waits");
		CHECK(s_frames == heard_before + 1u, "the packet on the channel was heard");
		tx_n = 0;
		start_ms = 0;
		for (unsigned i = 0; i < 400 && !tx_count; i++) {
			noise_ms(10);
			start_ms = SYSTEM_Ms();
		}
		printf("transmit: %u ms after the channel went quiet, %u bits keyed\n", (unsigned)(start_ms - end_ms), (unsigned)tx_n);
		CHECK(tx_count == 1 && !s_qn && s_txn == 1, "sent once (%u)", (unsigned)tx_count);
		CHECK(start_ms - end_ms >= DCD_HOLD - 50u, "not within DCD_HOLD of the last flags (%u ms)", (unsigned)(start_ms - end_ms));
		CHECK(!tone_monitor, "the tone generator's monitor off");
		CHECK(reg2b_tx == 0x0011u, "transmitted with the radio's filters (REG_2B %04X)", reg2b_tx);

		/* what was keyed: 45 flags, the frame with its FCS, 3 flags */
		AX25_TxStart(&ref, 0, 0, 0, 0);
		{
			uint8_t full[AX25_MAX_FRAME];
			uint16_t f = AX25_Fcs(out, out_n);
			memcpy(full, out, out_n);
			full[out_n] = (uint8_t)f;
			full[out_n + 1] = (uint8_t)(f >> 8);
			AX25_TxStart(&ref, full, out_n + 2u, 45, 3);
			for (bits = 0; AX25_TxNext(&ref) >= 0; bits++)
				;
		}
		CHECK(tx_n == bits, "45 flags, the frame, 3 flags: %u bits (%u)", (unsigned)tx_n, bits);
		AX25_RxInit(&rx);
		{
			unsigned got = 0;
			for (uint32_t i = 0; i < tx_n; i++) {
				unsigned n = AX25_RxBit(&rx, tx_lv[i]);
				if (n == out_n && !memcmp(rx.buf, out, n))
					got++;
			}
			CHECK(got == 1, "the keyed levels decode to the frame sent, FCS good");
		}
		CHECK(probing && probe_listen_f == 14452000u && reg2b == (0x0011u | 0x0700u), "after: listening again, FLAT kept (%04X)", reg2b);
		heard_before = s_frames;
		noise_ms(100);
		play(frame, len, 30, 4);
		noise_ms(100);
		CHECK(s_frames == heard_before + 1u, "after: still decodes");
		CHECK(s_ovr == 0, "no overrun counted for the transmission (%u)", (unsigned)s_ovr);

		/* REC while a frame waits: it is dropped, nothing keyed */
		host_kiss(0x00, out, out_n);
		noise_ms(30);
		CHECK(s_qn, "a frame waits");
		press(KEY_HASH);
		CHECK(s_rec && !s_qn && s_note && !strcmp(s_note, "TX: NOT WHILE REC"), "REC: the waiting frame dropped (%s)",
		      s_note ? s_note : "");
		APP_USER.key(KEY_HASH);                              /* # claimed: key() leaves it to the edges */
		CHECK(s_rec, "# through key() while claimed: no second toggle");
		press(KEY_HASH);
		CHECK(!s_rec, "#: KISS again");
		noise_ms(1500);
		CHECK(tx_count == 1, "nothing keyed");

		/* a VFO with a shift, then with a tone: refused, the channel listened to is not the one transmitted on */
		gVfo.tx_freq = 14392000u;
		host_kiss(0x00, out, out_n);
		noise_ms(100);
		CHECK(tx_count == 1 && s_note && !strcmp(s_note, "TX: VFO HAS A SHIFT"), "shift refused (%s)", s_note ? s_note : "");
		gVfo.tx_freq = 0;
		gVfo.tx_tone = 1;
		host_kiss(0x00, out, out_n);
		noise_ms(100);
		CHECK(tx_count == 1 && s_note && !strcmp(s_note, "TX: VFO HAS A TONE"), "tone refused (%s)", s_note ? s_note : "");
		gVfo.tx_tone = 0;

		/* RADIO_TxRefusal says no */
		tx_refuse = "TX LOCK";
		host_kiss(0x00, out, out_n);
		noise_ms(1500);
		CHECK(tx_count == 1 && s_note && !strcmp(s_note, "TX LOCK") && !s_qn, "refused by the radio (%s)", s_note ? s_note : "");
		tx_refuse = 0;
		APP_USER.key(KEY_MENU);
		APP_USER.key(KEY_DOWN);                              /* back to APRS */
		CHECK(s_keep.src == SRC_APRS, "DOWN: APRS");
	}

	/* 0.4.4: the sampling stops by itself, and is started again */
	{
		uint32_t before;
		APP_USER.key(KEY_STAR);
		CHECK(!s_rst && !s_miss, "*: restarts and missing samples cleared");
		noise_ms(2000);
		CHECK(!s_rst && !s_miss, "steady wire: %u restarts, %u missing", (unsigned)s_rst, (unsigned)s_miss);
		for (unsigned i = 1; i <= 3; i++) {          /* in KISS, in KISS after a packet, in REC */
			if (i == 3)
				press(KEY_HASH);
			stalled = true;
			noise_ms(80);
			CHECK(s_rst == i - 1, "not before 0.1 s");
			noise_ms(50);
			CHECK(s_rst == i && s_stream && !stalled, "stall %u: started again (%u)", i, (unsigned)s_rst);
			if (i == 3) {
				before = s_rec_n;
				noise_ms(500);
				CHECK(s_rec_n > before + 1500u, "REC goes on after a restart");
				press(KEY_HASH);
			}
			before = s_frames;
			noise_ms(100);
			play(frame, len, 30, 4);
			noise_ms(100);
			CHECK(s_frames == before + 1, "a packet after restart %u is heard", i);
		}
		CHECK(!s_miss && !s_ovr, "a stall is no missing samples (%u) nor overrun (%u)", (unsigned)s_miss, (unsigned)s_ovr);
		drop_blocks = 5;
		noise_ms(500);
		CHECK(s_miss + s_dac_fill >= 4u * WIRE_BLOCK && s_miss + s_dac_fill <= 5u * WIRE_BLOCK && s_rst == 3 && (s_wire || s_miss < 16u),
		      "5 blocks lost: %u samples, %u filled in", (unsigned)s_miss, (unsigned)s_dac_fill);
		printf("stalls: %u restarts, %u samples counted missing of %u\n", (unsigned)s_rst, (unsigned)(s_miss + s_dac_fill), 5u * WIRE_BLOCK);

		/* 0.4.6: samples missing evenly (one in 685: 35 a second) and in jumps (10 and 40 at once, 35 a second too) */
		for (unsigned run = 1; run <= 40; run = run == 1 ? 10 : run * 4) {
			miss_run = run;
			miss_every = 685u * run;
			APP_USER.key(KEY_STAR);
			noise_ms(20000);
			printf("missing %u at once: L%u J%u Z%u\n", run, (unsigned)miss_rate(), (unsigned)s_jump, (unsigned)(s_clean * 100u / s_win));
			CHECK(miss_rate() >= 31u && miss_rate() <= 37u, "35 a second: %u", (unsigned)miss_rate());
			if (!s_wire)                                 /* filled in, so the windows see next to nothing */
				CHECK(s_jump <= 20u && s_miss < 32u, "filled in: J%u, %u not", (unsigned)s_jump, (unsigned)s_miss);
			else if (run == 1)
				CHECK(s_jump <= 20u && s_clean * 100u / s_win <= 60u, "evenly: J%u Z%u", (unsigned)s_jump, (unsigned)(s_clean * 100u / s_win));
			else if (run == 40)
				CHECK(s_jump >= 32u && s_clean * 100u / s_win >= 65u, "in jumps: J%u Z%u", (unsigned)s_jump, (unsigned)(s_clean * 100u / s_win));
			CHECK(!s_rst && !s_ovr, "missing samples are no stall (%u) nor overrun (%u)", (unsigned)s_rst, (unsigned)s_ovr);
		}
		miss_every = miss_run = 0;

		/* the main loop held for longer than STALL_MS while the wire goes on: an overrun, not a stall */
		APP_USER.key(KEY_STAR);
		held = true;
		noise_ms(173);
		held = false;
		noise_ms(300);
		CHECK(!s_rst && s_ovr == 1, "loop held 173 ms: %u restarts, %u overruns", (unsigned)s_rst, (unsigned)s_ovr);
		before = s_frames;
		play(frame, len, 30, 4);
		noise_ms(100);
		CHECK(s_frames == before + 1, "a packet after it is heard");

		/* 0.4.7: held, and the sampling stops meanwhile (on the radio about 30 s after opening): 0.1 s to notice, not 0.5 */
		{
			uint32_t t0;
			APP_USER.key(KEY_STAR);
			held = true;
			noise_ms(30);
			stalled = true;
			noise_ms(141);
			held = false;
			t0 = SYSTEM_Ms();
			while (!s_rst && SYSTEM_Ms() - t0 < 1000u)
				noise_ms(10);
			printf("held and stopped: started again %u ms after the hold\n", (unsigned)(SYSTEM_Ms() - t0));
			CHECK(s_rst == 1 && s_ovr == 1 && !stalled && SYSTEM_Ms() - t0 <= 150u, "held and stopped: %u restarts, %u ms",
			      (unsigned)s_rst, (unsigned)(SYSTEM_Ms() - t0));
			before = s_frames;
			play(frame, len, 30, 4);
			noise_ms(100);
			CHECK(s_frames == before + 1 && s_rst == 1, "a packet after that is heard");
		}
		APP_USER.key(KEY_STAR);
	}

	/* 0.5.1: diagnostics to the PC, only when it asks, as SetHardware frames; the main loop held shows in them */
	{
		uint32_t from = cable_n;
		unsigned lines = 0, gap = 0, ovr = 0, first = 0;
		noise_ms(1200);
		CHECK(cable_n == from, "no diagnostics unasked");
		host_kiss(0x06, (const uint8_t *)"D", 1);
		noise_ms(1200);
		held = true;
		noise_ms(210);
		held = false;
		noise_ms(700);
		host_kiss(0x06, (const uint8_t *)"d", 1);
		noise_ms(50);
		for (uint32_t i = from; i + 3u < cable_n; i++)
			if (cable[i] == FEND && cable[i + 1u] == 0x06 && cable[i + 2u] == 'D') {
				unsigned ms, g, own, ov;
				char b[128] = "";
				for (unsigned k = 0; k < sizeof b - 1u && cable[i + 2u + k] != FEND; k++)
					b[k] = (char)cable[i + 2u + k];
				CHECK(sscanf(b, "D %u %u %u %u", &ms, &g, &own, &ov) == 4, "a line: %s", b);
				if (!lines++)
					first = ov;
				ovr = ov;
				if (g > gap)
					gap = g;
			}
		CHECK(lines == 4 && gap >= 2100u && gap <= 2300u && ovr == first + 1u, "%u lines, longest gap %u, %u overruns", lines, gap, ovr - first);
		from = cable_n;
		noise_ms(1200);
		CHECK(cable_n == from, "and none after d");
	}

	/* 0.5.0: one level wrong, or one bit missing, at every place of a frame: repaired to the same frame, or not at all */
	{
		static uint8_t lv[4096];
		uint8_t text[AX25_MAX_FRAME];            /* the beacon has 8-bit bytes in it: those are not repaired (fix_sane) */
		unsigned text_n = tnc_ax25_build_ui(text, sizeof text, "APZUV5", "OK1CDJ-7", "WIDE1-1",
		                                    (const uint8_t *)"!5005.00N/01425.00E-TNC WIRE 0.5", 32);
		unsigned m = 0, same[2] = {0}, other = 0, none = 0, places = 0;
		uint32_t before, fixed0;
		Ax25Tx_t t;
		int l;
		for (unsigned i = 0; i < 4u && (!s_fix || s_flat); i++)   /* the tests above pressed MENU */
			APP_USER.key(KEY_MENU);
		CHECK(s_fix && !s_flat, "MENU: STD+ within four presses");
		CHECK(fix_sane(text, text_n - 2u) && !fix_sane(frame, len - 2u), "only plain text is repaired");
		for (unsigned k = 0; k < 2u; k++) {      /* the second time the same as an I frame of a connection (0.95) */
		if (k) {
			uint16_t f;
			text[21] = 0x4A;
			CHECK(fix_sane(text, text_n - 2u), "an I frame is");
			text[21] = 0x41;
			CHECK(!fix_sane(text, text_n - 2u), "RR is not");
			text[21] = 0x4A;
			f = AX25_Fcs(text, text_n - 2u);
			text[text_n - 2u] = (uint8_t)f;
			text[text_n - 1u] = (uint8_t)(f >> 8);
			m = same[0] = same[1] = other = none = places = 0;
		}
		AX25_TxStart(&t, text, text_n, 3, 2);
		while ((l = AX25_TxNext(&t)) >= 0 && m < sizeof lv)
			lv[m++] = (uint8_t)l;
		for (unsigned kind = 0; kind < 2; kind++)
			for (unsigned at = 3u * 8u + 24u; at + 2u * 8u + 1u < m; at++) {   /* behind the three bytes the search wants whole */
				Dual_t *d = &s_m->dual;
				unsigned n = 0;
				if (kind && lv[at] != lv[at - 1u])
					continue;            /* a level less in a row of the same: that is a 1 less */
				tw_dual_init(d, DEMOD_RATE);
				for (unsigned i = 0; i < m; i++)
					if (!kind || i != at)
						(void)tw_rxbit(&d->d[0].ax, lv[i] ^ (!kind && i == at));
				clock_n += WIRE_RATE / 40u;
				for (unsigned i = 0; i < 20u && !n; i++)
					n = fix_run(d, s_m->fixed);
				places++;
				if (n == text_n - 2u && !memcmp(s_m->fixed, text, n))
					same[kind]++;
				else if (n)
					other++;
				else
					none++;
			}
		printf("repair: %u places, %u wrong levels and %u missing bits mended, %u not, %u to something else\n", places, same[0], same[1],
		       none, other);
		CHECK(!other && same[0] + same[1] >= places * 95u / 100u, "repaired %u + %u of %u, %u wrong", same[0], same[1], places, other);
		}

		/* the whole way: a bit's worth of samples missing in a packet; and MENU: STD+, FLAT+, STD, FLAT */
		tw_dual_init(&s_m->dual, DEMOD_RATE);
		noise_ms(200);
		for (unsigned on = 1; on < 2; on--) {
			CHECK(s_fix == (on != 0) && !s_flat, "MENU: repair %u", on);
			before = s_frames;
			fixed0 = s_fixed;
			miss_run = 20;
			miss_every = 1u << 30;
			clock_n = miss_every - WIRE_RATE / 2u;       /* half a second into it */
			s_t = SYSTEM_Raw();
			s_seen = SYSTEM_Ms();
			play(text, text_n, 30, 4);
			noise_ms(300);
			miss_every = miss_run = 0;
			if (!s_wire) {                               /* filled in: no repair needed */
				CHECK(s_frames == before + 1u && s_fixed == fixed0, "20 samples missing, filled in: %u heard, %u repaired",
				      (unsigned)(s_frames - before), (unsigned)(s_fixed - fixed0));
				APP_USER.key(KEY_MENU);
				APP_USER.key(KEY_MENU);
				continue;
			}
			CHECK(s_frames == before + on && s_fixed == fixed0 + on, "20 samples missing, repair %u: %u heard, %u repaired", on,
			      (unsigned)(s_frames - before), (unsigned)(s_fixed - fixed0));
			CHECK(!on || s_m->line[0][0] == '+', "marked on the list");
			APP_USER.key(KEY_MENU);
			APP_USER.key(KEY_MENU);
		}
		CHECK(s_fix && !s_flat && !(s_keep.flat & 2u), "MENU four times: as before");
	}

	/* 0.4.5: the 2200 Hz tone 3 dB down, in noise: the extra decisions hear more than either demodulator's own */
	{
		uint32_t before = s_frames, own0 = s_m->dual.d[0].ax.frames, own1 = s_m->dual.d[1].ax.frames, copies;
		double ph2 = 0, tb2 = 0;
		cable_n = 0;
		for (int c = 0; c < 100; c++) {
			int lv;
			AX25_TxStart(&t, frame, len, 20, 3);
			while ((lv = AX25_TxNext(&t)) >= 0)
				for (tb2 += WIRE_RATE / 1200.0; tb2 >= 1.0; tb2 -= 1.0) {
					wire(4000 * (lv ? 1.0 : 0.708) * sin(ph2) + gauss() * 2000);
					ph2 += 2 * M_PI * (lv ? 1200.0 : 2200.0) / WIRE_RATE;
				}
			for (unsigned i = 0; i < WIRE_RATE / 5u; i++)
				wire(gauss() * 2000);
		}
		own0 = s_m->dual.d[0].ax.frames - own0;
		own1 = s_m->dual.d[1].ax.frames - own1;
		copies = kiss_frames(frame, len - 2, &matching);   // without the FCS
		printf("uneven tones: %u of 100 heard, the demodulators' own %u and %u\n", (unsigned)(s_frames - before), (unsigned)own0, (unsigned)own1);
		CHECK(s_frames - before > own0 + own1 && s_frames - before <= 100u, "more with the extra decisions");
		CHECK(copies == s_frames - before && matching == copies, "each once and as sent (%u, %u)", (unsigned)copies, matching);
		before = s_frames;
		noise_ms(60000);
		CHECK(s_frames == before, "no packets out of a minute of noise (%u)", (unsigned)(s_frames - before));
	}

	/* 0.6: A/B, the DAC taken, the output opened behind the app's back, Bluetooth with the DAC closed, the choice kept */
	{
		uint32_t before;
		if (wired)
			ab();
		APP_USER.key(KEY_AB);
		CHECK(!s_wire && runs(false) && s_note == AB_ASK, "A/B once: asked, still the DAC");
		noise_ms(8000);
		CHECK(!s_note, "and the question goes");
		APP_USER.key(KEY_AB);
		CHECK(!s_wire && s_note == AB_ASK, "too late: asked again");
		APP_USER.key(KEY_AB);
		CHECK(s_wire && runs(true) && s_note == AB_WIRE, "twice: the wire");
		APP_USER.key(KEY_AB);
		CHECK(!s_wire && runs(false) && !s_note, "back with one press");
		if (wired)
			ab();
		for (unsigned i = 0; i < 2; i++) {
			ab();
			wired = !wired;
			CHECK(s_wire == wired && runs(wired) && !s_why, "A/B: %s", wired ? "the wire" : "the DAC");
			before = s_frames;
			noise_ms(300);
			play(frame, len, 30, 4);
			noise_ms(100);
			CHECK(s_frames == before + 1u && !s_ovr && !s_rst && s_miss < 16u, "a packet after A/B");   /* in blocks of 32, a tick each 240: the count is up to 15 too high */
			noise_ms(6000);                              /* a save is refused within 5 s of the last */
			APP_USER.leave();
			CHECK(!streaming && !pin_claimed && dac_as_it_was(), "leave: the input as it was");
			APP_USER.enter();
			CHECK(s_wire == wired && runs(wired), "opened again: the input kept");
			APP_USER.tick(true);
		}
		if (wired)
			ab();
		noise_ms(100);
		r_con1 |= DAC_RIGHT;
		noise_ms(20);
		CHECK(!(r_con1 & DAC_LET) && (r_con1 & 1u << 25), "the output let go of again");
		ab();
		dac_taken = true;
		ab();
		CHECK(s_why && !strcmp(s_why, "NO DAC") && !wire_tap, "the DAC taken: said so");
		noise_ms(300);
		ab();
		CHECK(!s_why && runs(true), "and the wire can still be chosen");
		dac_taken = false;
		r_con1 &= ~DAC_RIGHT;
		gBtLe.step = 6;
		ab();
		CHECK(s_why && !wire_tap, "closed, with Bluetooth on: not opened");
		ab();
		r_con1 |= DAC_RIGHT;
		ab();
		CHECK(!s_why && runs(false), "open, with Bluetooth on: used");
		gBtLe.step = 0;

		/* what the battery reading costs: 200 packets of 0.6 s, without it and with it once a second */
		uint8_t text[AX25_MAX_FRAME];
		unsigned text_n = tnc_ax25_build_ui(text, sizeof text, "APZUV5", "OK1CDJ-7", "WIDE1-1",
		                                    (const uint8_t *)"!5005.00N/01425.00E-TNC WIRE 0.6", 32);
		unsigned got[2];
		for (unsigned b = 0; b < 2; b++) {
			uint32_t fixed = s_fixed;
			battery = b ? 750u : 0;
			before = s_frames;
			for (unsigned i = 0; i < 200; i++) {
				play(text, text_n, 30, 4);
				noise_ms(137);
			}
			got[b] = s_frames - before;
			printf("battery reading %s: %u of 200 heard, %u of them repaired, %u blocks taken\n", b ? "once a second" : "off", got[b],
			       (unsigned)(s_fixed - fixed), (unsigned)s_dac_turns);
		}
		battery = 0;
		CHECK(got[0] >= 198u && got[1] >= 100u, "%u and %u of 200", got[0], got[1]);
	}

	/* 0.7: Bluetooth */
	{
		static const uint8_t U[13] = { 0xBB, 0x68, 0x1F, 0x96, 0xB0, 0x01, 0x49, 0xAE, 0xC9, 0x46, 0x2A, 0xBA, 0 };
		static const BtRaw_t none;
		uint8_t text[AX25_MAX_FRAME], q[32];
		unsigned text_n = tnc_ax25_build_ui(text, sizeof text, "APZUV5", "OK1CDJ-7", "WIDE1-1",
		                                    (const uint8_t *)"!5005.00N/01425.00E-TNC WIRE \xC0\xDB", 32), m;
		uint32_t before, tx0 = tx_count;

		CHECK(!s_bt && !gBtRaw.acl && !advertising, "Bluetooth off until V/M");
		no_bt = true;
		APP_USER.key(KEY_VM);
		CHECK(!s_bt && !strcmp(s_note, "NO BLUETOOTH") && !memcmp(&gBtRaw, &none, sizeof none), "no Bluetooth: said so");
		no_bt = false;
		APP_USER.key(KEY_VM);
		CHECK(s_bt && advertising && gBtRaw.adv_len == 31 && (s_keep.flat & 8u), "V/M: on, to be found");
		CHECK(gBtRaw.adv[3] == 17 && gBtRaw.adv[4] == 7 && !memcmp(gBtRaw.adv + 5, U, 12) && gBtRaw.adv[17] == 1, "the service is advertised");

		phone_in();
		noise_ms(50);
		ASK(0x02, 0x05, 0x02);                         SAYS(0x03, 23, 0);
		ASK(0x10, 1, 0, 0xFF, 0xFF, 0x00, 0x28);       SAYS(0x11, 6, 1, 0, 3, 0, 0x00, 0x18);
		ASK(0x10, 4, 0, 0xFF, 0xFF, 0x00, 0x28);
		CHECK(reply_n == 22 && reply[1] == 20 && reply[2] == 4 && reply[4] == H_CCCD && !memcmp(reply + 6, U, 12) && reply[18] == 1, "the service");
		ASK(0x10, 10, 0, 0xFF, 0xFF, 0x00, 0x28);      SAYS(0x01, 0x10, 10, 0, 0x0A);
		q[0] = 0x06; q[1] = 1; q[2] = 0; q[3] = q[4] = 0xFF; q[5] = 0; q[6] = 0x28;
		memcpy(q + 7, U, 12); q[19] = 1; q[20] = q[21] = q[22] = 0;
		to_radio(q, 23);                               SAYS(0x07, 4, 0, H_CCCD, 0);
		ASK(0x08, 4, 0, H_CCCD, 0, 0x03, 0x28);
		CHECK(reply_n == 23 && reply[2] == 5 && reply[4] == 0x0C && reply[5] == H_TO && reply[19] == 2, "written to: with an answer and without");
		ASK(0x08, 6, 0, H_CCCD, 0, 0x03, 0x28);
		CHECK(reply_n == 23 && reply[2] == 8 && reply[4] == 0x12 && reply[5] == H_FROM && reply[19] == 3, "from the TNC: notify, read");
		ASK(0x04, H_CCCD, 0, H_CCCD, 0);               SAYS(0x05, 1, H_CCCD, 0, 0x02, 0x29);
		ASK(0x0A, H_FROM, 0);                          SAYS(0x0B);
		ASK(0x0A, H_SAYS, 0);
		CHECK(reply_n == 19 && !memcmp(reply, "\x0BWrite KISS data:01", 19), "says that it sets the frequency");
		ASK(0x04, H_SAYS, 0, H_SAYS, 0);               SAYS(0x05, 1, H_SAYS, 0, 0x01, 0x29);
		ASK(0x0A, H_TO, 0);                            SAYS(0x01, 0x0A, H_TO, 0, 0x02);
		play(text, text_n, 30, 4);
		noise_ms(100);
		CHECK(!notified && !s_bkiss && !want_lo, "nothing until it listens");
		ASK(0x12, H_CCCD, 0, 1, 0);                    SAYS(0x13);
		noise_ms(20);
		con_event(8);
		for (unsigned i = 0; i < 100 && (i < 20 || s_redraw); i++)
			noise_ms(50);                            /* nothing is drawn within DCD_HOLD of a packet, or of noise like one */
		CHECK(!strncmp(s_m->shown[1], "RX ", 3) && strstr(s_m->shown[1], " BT "), "the count once it listens: %s", s_m->shown[1]);
		press(KEY_HASH);
		s_note = "BT OFF";
		for (unsigned i = 0; i < 100 && (i < 2 || strncmp(s_m->shown[1], "REC KB", 6)); i++)
			noise_ms(50);
		CHECK(s_rec && !strncmp(s_m->shown[1], "REC KB", 6), "REC shown over a message: %s", s_m->shown[1]);
		press(KEY_HASH);
		s_note = 0;
		CHECK(BLE_Listening() && want_lo == 192 && want_hi == 204 && want_lat == 6 && want_to == 600, "240 ms, 6 skipped asked for: %u to %u, %u", want_lo, want_hi, want_lat);

		/* packets at 240 ms and two notifications each, over both ways */
		con_ms = 240;
		cable_n = phone_n = 0;
		before = s_frames;
		for (unsigned i = 0; i < 20; i++) {
			play(text, text_n, 30, 4);
			noise_ms(200);
		}
		noise_ms(3000);
		CHECK(kiss_frames(text, text_n - 2u, &matching) == 20 && matching == 20, "the cable has them too");
		memcpy(cable, phone, phone_n);
		cable_n = phone_n;
		m = kiss_frames(text, text_n - 2u, &matching);
		printf("Bluetooth: %u frames, %u as sent, %u heard, in %u notifications\n", m, matching, (unsigned)(s_frames - before), notified);
		CHECK(m == 20 && matching == 20 && s_bkiss == 20 && !BLE_Dropped(), "20 packets to the phone");

		/* 0.91: two frames with one flag between them: the first goes to the phone when the second is over; not for ever on a busy channel */
		phone_n = 0;
		play(text, text_n, 30, 0);
		CHECK(!phone_n, "the first one is just over");
		play(text, text_n, 1, 0);
		CHECK(!phone_n, "nothing to the phone during the second: %u bytes", (unsigned)phone_n);
		play(0, 0, 1, 0);
		noise_ms(3000);
		memcpy(cable, phone, phone_n);
		cable_n = phone_n;
		CHECK(kiss_frames(text, text_n - 2u, &matching) == 2 && matching == 2, "both after it: %u", matching);
		phone_n = 0;
		play(text, text_n, 30, 4);
		play(0, 0, 1050, 0);                         /* flags for 7 s */
		CHECK(!phone_n, "still waits");
		play(0, 0, 750, 0);
		CHECK(phone_n > text_n, "after 10 s it goes: %u", (unsigned)phone_n);
		noise_ms(1000);
		phone_n = 0;

		/* 0.73: 13 samples gone at each connection event, as recorded on a radio: the DAC input fills them in */
		if (!s_wire) {
			unsigned plain = 0;
			for (unsigned i = 0; i < 4u && (!s_fix || s_flat); i++)
				APP_USER.key(KEY_MENU);
			APP_USER.key(KEY_STAR);
			before = s_frames;
			miss_every = 255u * 24u;
			miss_run = 13;
			for (unsigned i = 0; i < 100; i++) {
				uint32_t f = s_fixed, h = s_frames;
				play(frame, len, 30, 4);                 /* 8-bit bytes in it: never repaired */
				noise_ms(137);
				plain += s_frames > h && s_fixed == f;
			}
			printf("13 samples gone every 255 ms: %u of 100 heard without a repair, %u a second filled in\n", plain, (unsigned)miss_rate());
			CHECK(plain >= 60u, "%u of 100", plain);
			CHECK(miss_rate() >= 45u && miss_rate() <= 55u && s_miss < 32u, "counted: %u a second, %u not filled", (unsigned)miss_rate(), (unsigned)s_miss);
			miss_every = miss_run = 0;
		}

		/* 0.93: the system repeats the last sample for the missing ones, the app makes a line of them; an older one leaves them out and
		 * the app fills them in. With the repeated ones left as they came 80 to 86 of these 200 were heard */
		if (!s_wire) {
			unsigned got[2];
			for (unsigned b = 0; b < 2; b++) {
				uint32_t f0;
				srand(93);
				catches = !b;
				miss_every = WIRE_RATE / 10u + 7u;
				miss_run = 13;
				APP_USER.key(KEY_STAR);
				f0 = s_frames;
				for (unsigned i = 0; i < 200; i++) {
					play(frame, len, 30, 4);
					noise_ms(137);
				}
				got[b] = s_frames - f0;
				CHECK(miss_rate() >= 100u && miss_rate() <= 160u, "%u a second made a line", (unsigned)miss_rate());
				miss_every = miss_run = 0;
				noise_ms(50);
				catches = false;
			}
			printf("13 samples gone each 100 ms: repeated by the system %u of 200 heard, left out %u\n", got[0], got[1]);
			CHECK(got[0] >= 115u && got[1] >= 95u, "%u and %u of 200", got[0], got[1]);
		}

		/* 0.74: the battery read meanwhile, for less and for more than GAP_MAX: what the system puts in is not filled in again */
		for (unsigned hold = 40; hold <= 640 && !s_wire; hold *= 4) {
			uint32_t f0;
			battery = 750;
			battery_hold = hold;
			APP_USER.key(KEY_STAR);
			f0 = wire_filled;
			noise_ms(20000);
			CHECK(wire_filled - f0 >= 18u * hold && s_dac_fill <= 20u && s_miss < 32u, "battery, %u samples: %u put in by the system, %u by the app, %u missing",
			      hold, (unsigned)(wire_filled - f0), (unsigned)s_dac_fill, (unsigned)s_miss);
			battery = battery_hold = 0;
			noise_ms(100);
		}

		/* its commands */
		phone_kiss("I500 2");
		noise_ms(20);
		con_event(8);
		CHECK(want_lo == 396 && want_hi == 408 && want_lat == 2, "I500 2: %u to %u, %u", want_lo, want_hi, want_lat);
		{
			const uint8_t e[12] = { 0x3E, 10, 0x03, 0, HANDLE, 0, 408 & 255, 408 >> 8, 2, 0, 600 & 255, 600 >> 8 };
			event(e, sizeof e);
		}
		host_kiss(0x06, (const uint8_t *)"I240 3", 6);   /* the PC may ask for it too */
		noise_ms(100);
		con_event(8);
		CHECK(want_lo == 192 && want_hi == 204 && want_lat == 3, "from the cable, I240 3: %u to %u, %u", want_lo, want_hi, want_lat);
		host_kiss(0x01, (const uint8_t *)"\x1E", 1);
		noise_ms(50);
		CHECK(s_txdelay == 300u, "TXDELAY after it: %u", s_txdelay);
		want_lo = 0;
		phone_kiss("I5000");
		phone_kiss("I1500 4");
		noise_ms(20);
		con_event(8);
		CHECK(!want_lo && BLE_Interval() == 510 && BLE_Latency() == 2, "impossible ones not asked for; %u ms now", BLE_Interval());
		cable_n = phone_n = 0;
		phone_kiss("D");
		noise_ms(7500);
		CHECK(!cable_n && phone_n > 100u, "diagnostics to the phone alone");
		{
			unsigned lines = 0, v[29], got = 0;
			for (uint32_t i = 0; i + 3u < phone_n; i++)
				if (phone[i] == FEND && phone[i + 1u] == K_HARD) {
					char *t = (char *)phone + i + 3u, *end;
					for (got = 0; got < 29u; got++, t = end) {
						v[got] = (unsigned)strtoul(t, &end, 10);
						if (end == t)
							break;
					}
					lines++;
				}
			CHECK(lines == 3 && got == 29 && v[26] == s_wire && !v[21] && !v[24] && v[25] == s_freq && v[10] == 510 && v[11] == 2 && !v[12] && !v[13] && v[14] > 50u, "%u lines of %u numbers: %u %u %u %u %u", lines, got, v[21], v[22], v[23], v[24], v[25]);
		}
		phone_kiss("d");
		noise_ms(500);
		phone_n = 0;
		noise_ms(3000);
		CHECK(!phone_n, "none after d");

		/* 0.8: the phone transmits, but not until 0 is pressed */
		{
			static const uint8_t slot[1] = { 5 }, p255[1] = { 255 };
			uint8_t sabm[AX25_MAX_FRAME], five[5][AX25_MAX_FRAME];
			unsigned five_n = 0;
			uint32_t den;
			(void)tnc_ax25_build_ui(sabm, sizeof sabm, "OK0NAG", "OK1CDJ-7", "", (const uint8_t *)"x", 1);
			sabm[14] = 0x3F;                         /* control SABM with P; no PID, nothing after it: 15 bytes */
			for (unsigned i = 0; i < 5; i++) {
				char t[] = ">queue 0 \xC0\xDB";
				t[7] = (char)('1' + i);
				five_n = tnc_ax25_build_ui(five[i], sizeof five[i], "APZUV5", "OK1CDJ-9", "WIDE1-1", (const uint8_t *)t, sizeof t - 1u) - 2u;
			}
			host_kiss(0x02, p255, 1);
			host_kiss(0x03, slot, 1);
			APP_USER.key(KEY_UP);
			CHECK(s_keep.src == SRC_VFO, "VFO");
			phone_frame(text, text_n - 2u);
			noise_ms(2000);
			CHECK(!reply_n && tx_count == tx0 && !s_qn && !strcmp(s_note, "BT TX: PRESS 0"), "not before 0: %s", s_note ? s_note : "");
			APP_USER.key(KEY_0);
			CHECK(s_btx && !strcmp(s_note, "BT TX ON 144.520"), "0: allowed (%s)", s_note ? s_note : "");
			tx_n = 0;
			phone_frame(text, text_n - 2u);
			noise_ms(3000);
			CHECK(tx_count == tx0 + 1u && keyed(text, text_n - 2u) == 1, "the phone's packet on the air once: %u", (unsigned)(tx_count - tx0));
			tx_n = 0;
			phone_frame(sabm, 15);
			noise_ms(3000);
			CHECK(tx_count == tx0 + 2u && keyed(sabm, 15) == 1, "SABM, 15 bytes, sent");
			{
				uint8_t full[17];
				uint16_t f = AX25_Fcs(sabm, 15);
				uint32_t h = s_frames;
				memcpy(full, sabm, 15);
				full[15] = (uint8_t)f;
				full[16] = (uint8_t)(f >> 8);
				play(full, 17, 30, 4);
				noise_ms(1000);
				CHECK(s_frames == h + 1u, "and heard");
			}

			/* five UI frames at once: all wait, and each is keyed by itself */
			tx_n = 0;
			den = s_den;
			for (unsigned i = 0; i < 5; i++)
				phone_frame(five[i], five_n);
			noise_ms(9000);
			CHECK(tx_count == tx0 + 7u && s_den == den && !s_qn && s_batch == 1, "all out, five keyings: %u", (unsigned)(tx_count - tx0));
			for (unsigned i = 0; i < 5; i++)
				CHECK(keyed(five[i], five_n) == 1, "number %u once", i + 1u);

			/* 0.95: a window of a connection in one keying, what may not go with it in others */
			{
				static uint8_t w[8][150];
				const unsigned W = 144;              /* 128 bytes of text, without the FCS */
				uint32_t was, txn, no;
				for (unsigned i = 0; i < 8; i++) {
					memcpy(w[i], sabm, 14);
					w[i][14] = (uint8_t)(i << 1);    /* I, S i */
					w[i][15] = 0xF0;
					for (unsigned j = 16; j < W; j++)
						w[i][j] = (uint8_t)('A' + (i * 7u + j) % 50u);
				}
#define BUSY()     play(0, 0, 60, 0)                 /* flags: nothing is keyed for half a second */
#define START()    (BUSY(), was = tx_count, txn = s_txn, no = s_pn, den = s_den, tx_n = 0)
				START();
				for (unsigned i = 0; i < 4; i++)
					phone_frame(w[i], W);
				sabm[14] = 0x11;                     /* and RR with P behind them, as PocketPacket asks when its time is up */
				phone_frame(sabm, 15);
				noise_ms(20);
				CHECK(s_qn == 5 && tx_count == was, "a window and RR wait: %u", s_qn);
				noise_ms(9000);
				CHECK(tx_count == was + 1u && s_txn == txn + 5u && !s_qn && s_batch == 5, "one keying: %u, %u frames", (unsigned)(tx_count - was), (unsigned)(s_txn - txn));
				for (unsigned i = 0; i < 4; i++)
					CHECK(keyed(w[i], W) == 1, "I %u once", i);
				CHECK(keyed(sabm, 15) == 1, "RR once");
				CHECK(s_pn == no + 5u && (s_pout & 0x3FFu) == 0x155u, "each told as sent: %x", (unsigned)(s_pout & 0x3FFu));
				/* the line goes on over the joints: not one flag broken, 3 between two frames */
				{
					unsigned at = 0, flags = 0, run = 0;
					uint8_t sr = 0;
					bool last = true;
					for (unsigned i = 0; i < tx_n; i++) {
						sr = (uint8_t)(sr >> 1 | (tx_lv[i] == last) << 7);
						last = tx_lv[i];
						if (sr == 0x7E) {
							run = flags && i - at == 8u ? run + 1u : 1u;
							if (run > 3u && flags > 45u && i < tx_n - 1u)
								CHECK(false, "more than three flags at bit %u", i);
							at = i;
							flags++;
						}
					}
					CHECK(flags == 45u + 4u * 3u + 3u, "flags: 45, 3 at each joint, 3 at the end: %u", flags);
				}

				START();                             /* six wait, the seventh is refused; 700 bytes: four of these and the rest */
				for (unsigned i = 0; i < 7; i++)
					phone_frame(w[i], W);
				noise_ms(20);
				CHECK(s_qn == 6 && s_den == den + 1u && s_pwhy == NO_ROOM, "six wait: %u", s_qn);
				noise_ms(12000);
				CHECK(tx_count == was + 2u && s_txn == txn + 6u && s_batch == 2, "four and two: %u keyings, %u last", (unsigned)(tx_count - was), s_batch);

				START();                             /* a UI frame between: on its own, in its place */
				phone_frame(w[0], W);
				phone_frame(five[0], five_n);
				phone_frame(w[1], W);
				phone_frame(w[2], W);
				noise_ms(9000);
				CHECK(tx_count == was + 3u && s_txn == txn + 4u && s_batch == 2, "I, UI, I and I: %u keyings", (unsigned)(tx_count - was));

				START();                             /* the cable's and the phone's: never in one */
				host_kiss(0x00, w[0], W);
				phone_frame(w[1], W);
				phone_frame(w[2], W);
				noise_ms(9000);
				CHECK(tx_count == was + 2u && s_txn == txn + 3u && s_batch == 2, "the cable, then the phone: %u keyings", (unsigned)(tx_count - was));

				{
					uint8_t d100 = 100, d30 = 30;    /* TXDELAY 1 s: 5 s are reached by the time, not by the bytes */
					host_kiss(0x01, &d100, 1);
					START();
					for (unsigned i = 0; i < 5; i++)
						phone_frame(w[i], 115);
					noise_ms(12000);
					CHECK(tx_count == was + 1u && s_batch == 5, "5 of 117 bytes and 1 s, just 5 s: %u keyings, %u", (unsigned)(tx_count - was), s_batch);
					START();
					for (unsigned i = 0; i < 5; i++)
						phone_frame(w[i], 116);
					noise_ms(12000);
					CHECK(tx_count == was + 2u && s_batch == 1, "a byte more in each: over 5 s, %u keyings, %u", (unsigned)(tx_count - was), s_batch);
					host_kiss(0x01, &d30, 1);
				}

				START();                             /* the radio refuses: all of them are told so */
				phone_frame(w[0], W);
				phone_frame(w[1], W);
				tx_refuse = "TX LOCK";
				noise_ms(3000);
				CHECK(tx_count == was && !s_qn && s_den == den + 2u && (s_pout & 15u) == (P_REFUSED << 2 | P_REFUSED), "both refused: %x", (unsigned)(s_pout & 15u));
				tx_refuse = 0;

				/* the phone in the middle of the next frame: waited for; when it stops there, half a second */
				for (unsigned stops = 0; stops < 2; stops++) {
					uint32_t at;
					BUSY();
					noise_ms(1500);                  /* the channel is free again */
					was = tx_count, txn = s_txn, tx_n = 0;
					phone_frame(w[0], 40);
					ASK(0x52, H_TO, 0, 0xC0, 0x00, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17);
					at = SYSTEM_Ms();
					if (!stops) {
						for (unsigned i = 0; i < 4; i++) {   /* slower than MORE_MS in all, each piece in time */
							noise_ms(300);
							ASK(0x52, H_TO, 0, 1, 2, 3, 4, 5, 6, 7, 8);
						}
						noise_ms(300);
						CHECK(tx_count == was && s_qn == 1, "waited for the rest");
						ASK(0x52, H_TO, 0, 0xC0);
						noise_ms(4000);
						CHECK(tx_count == was + 1u && !s_qn, "then sent: %u", (unsigned)(tx_count - was));
					} else {
						noise_ms(400);
						CHECK(tx_count == was, "still waiting");
						while (tx_count == was && SYSTEM_Ms() - at < 5000u)
							noise_ms(20);
						CHECK(tx_count == was + 1u && SYSTEM_Ms() - at < 2500u && s_txn == txn + 1u, "the phone stopped: sent after %u ms", (unsigned)(SYSTEM_Ms() - at));
						ASK(0x52, H_TO, 0, 0xC0);        /* the end of the piece of a frame */
						noise_ms(3000);
					}
				}
				BUSY();                              /* two whole ones, the second 300 ms late in its middle: one keying */
				noise_ms(1500);
				was = tx_count, txn = s_txn, tx_n = 0;
				phone_frame(w[0], W);
				{
					uint8_t half[20] = { 0xC0, 0 }, d[23] = { 0x52, H_TO, 0 };
					memcpy(half + 2, w[1], 18);
					memcpy(d + 3, half, 20);
					to_radio(d, 23);
					noise_ms(300);
					for (unsigned at = 18; at < W; at += 20u) {
						unsigned m = W - at < 20u ? W - at : 20u;
						memcpy(d + 3, w[1] + at, m);
						to_radio(d, 3u + m);
					}
					ASK(0x52, H_TO, 0, 0xC0);
				}
				noise_ms(5000);
				CHECK(tx_count == was + 1u && s_txn == txn + 2u && s_batch == 2 && keyed(w[0], W) == 1 && keyed(w[1], W) == 1,
				      "the late second one went along: %u keyings", (unsigned)(tx_count - was));

				/* the phone's pace, for the diagnostics */
				BUSY();
				phone_frame(w[0], 40);
				s_bin_gap = 0;
				noise_ms(300);
				phone_frame(w[1], 40);
				noise_ms(20);
				CHECK(s_bin_gap >= 250u && s_bin_gap <= 400u, "300 ms between two: %u", (unsigned)s_bin_gap);
				noise_ms(6000);
				s_bin_gap = 0;
				phone_frame(five[0], five_n);
				noise_ms(20);
				CHECK(s_bin_gap < 50u, "a pause with nothing waiting is not counted: %u", (unsigned)s_bin_gap);
				noise_ms(3000);
				sabm[14] = 0x3F;
				tx0 = tx_count - 6u;
			}

			/* 0 again: what waits goes, nothing more is keyed */
			host_kiss(0x00, five[0], five_n);        /* the PC's stays */
			play(0, 0, 60, 0);
			phone_frame(five[1], five_n);
			noise_ms(20);
			CHECK(s_qn == 2, "two wait on a busy channel: %u", s_qn);
			APP_USER.key(KEY_0);
			CHECK(!s_btx && s_qn == 1 && !s_m->q[0].phone, "0: the phone's is gone, the PC's waits");
			tx_n = 0;
			noise_ms(3000);
			CHECK(keyed(five[0], five_n) == 1 && !keyed(five[1], five_n) && !s_qn, "only the PC's was sent");

			/* bytes lost in the middle of a frame: it isn't put together over the gap */
			APP_USER.key(KEY_0);
			tx_n = 0;
			{
				uint32_t was = tx_count;
				ASK(0x52, H_TO, 0, 0xC0, 0x00, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17);
				noise_ms(20);
				for (unsigned i = 0; i < 80; i++) {      /* a transmission holds the tick: more than the ring takes */
					uint8_t p[31] = { HANDLE, 0x20, 27, 0, 23, 0, 4, 0, 0x52, H_TO, 0 };
					gBtRaw.acl(p, 31);
				}
				noise_ms(50);
				ASK(0x52, H_TO, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0xC0);
				noise_ms(2000);
				CHECK(tx_count == was, "nothing keyed from a broken frame");
				phone_frame(text, text_n - 2u);
				noise_ms(3000);
				CHECK(tx_count == was + 1u && keyed(text, text_n - 2u) == 1, "the next whole one is");

				/* the phone goes away with a frame waiting */
				play(0, 0, 60, 0);
				phone_frame(text, text_n - 2u);
				noise_ms(20);
				CHECK(s_qn == 1, "waits");
				ASK(0x12, H_CCCD, 0, 0, 0);
				noise_ms(3000);
				CHECK(!s_qn && tx_count == was + 1u, "dropped with the phone gone");
				ASK(0x12, H_CCCD, 0, 1, 0);
				noise_ms(50);
			}
			APP_USER.key(KEY_DOWN);

			/* 0.94: the source is APRS, the VFO elsewhere with all a channel can have: on 144.800, and the VFO as it was after it */
			{
				const Vfo_t mine = { .freq = 43350000u, .tx_freq = 43450000u, .rx_tone = 885, .tx_tone = 885, .narrow = true, .rx_only = true,
				                     .ptt_id = 3, .mod = MOD_AM, .wfm = true, .power = 1, .squelch = 4, .volume = 7, .step = 2 };
				const Vfo_t old = gVfo;
				uint32_t was = tx_count, no = s_pn;
				gVfo = mine;
				CHECK(s_keep.src == SRC_APRS && s_btx && !strcmp(s_note, "BT TX ON 144.800"), "the frequency told (%s)", s_note ? s_note : "");
				noise_ms(8000);
				CHECK(!s_note, "and gone again");
				tx_n = 0;
				phone_frame(text, text_n - 2u);
				noise_ms(20);
				CHECK(s_pn == no + 1u, "counted");
				noise_ms(3000);
				CHECK(tx_count == was + 1u && keyed(text, text_n - 2u) == 1, "sent with the source APRS");
				CHECK(tx_vfo.freq == 14480000u && !tx_vfo.tx_freq && !tx_vfo.tx_tone && !tx_vfo.rx_tone && !tx_vfo.narrow && !tx_vfo.rx_only
				      && !tx_vfo.ptt_id && tx_vfo.mod == MOD_FM && !tx_vfo.wfm && tx_vfo.power == 1, "on 144.800, plain FM, the VFO's power");
				CHECK(asked_f == 14480000u && end_f == 14480000u, "the radio's own checks are for that frequency");
				CHECK(!memcmp(&gVfo, &mine, sizeof mine) && probe_vfo_f == mine.freq && probing && probe_listen_f == 14480000u, "the VFO as it was, listening on");
				CHECK((s_pout & 3u) == P_SENT, "told: sent");

				host_kiss(0x00, five[0], five_n);        /* the cable has no key 0: the VFO only, as before */
				noise_ms(1000);
				CHECK(tx_count == was + 1u && !strcmp(s_note, "CABLE TX: VFO ONLY") && s_pn == no + 1u, "the cable refused");

				tx_refuse = "TX LOCK";
				phone_frame(text, text_n - 2u);
				noise_ms(100);
				CHECK((s_pout & 15u) == (P_SENT << 2 | P_REFUSED) && s_pwhy == NO_RADIO && !memcmp(&gVfo, &mine, sizeof mine), "the radio refused: %X, %u", (unsigned)s_pout, s_pwhy);
				tx_refuse = 0;

				/* P = 0 of another program: seldom, not never */
				{
					static const uint8_t p0[1] = { 0 }, s0[1] = { 1 };
					host_kiss(0x02, p0, 1);
					host_kiss(0x03, s0, 1);
					phone_frame(text, text_n - 2u);
					noise_ms(30000);
					CHECK(tx_count == was + 2u && !s_qn, "P = 0 transmits");
					host_kiss(0x02, p255, 1);
					host_kiss(0x03, slot, 1);
					noise_ms(50);
				}

				/* the source changed under a waiting frame: it goes, it was for the other frequency */
				play(0, 0, 60, 0);
				phone_frame(text, text_n - 2u);
				noise_ms(20);
				CHECK(s_qn == 1, "waits");
				APP_USER.key(KEY_UP);
				CHECK(!s_qn && (s_pout & 3u) == P_REFUSED && s_pwhy == NO_MORE, "gone with the source");
				phone_frame(text, text_n - 2u);          /* the VFO has a shift */
				noise_ms(1000);
				CHECK(tx_count == was + 2u && s_pwhy == NO_SHIFT, "a VFO with a shift: refused, %u", s_pwhy);
				APP_USER.key(KEY_DOWN);
				APP_USER.key(KEY_0);
				phone_frame(text, text_n - 2u);
				noise_ms(100);
				CHECK(!s_btx && s_pwhy == NO_KEY0 && (s_pout & 3u) == P_REFUSED && tx_count == was + 2u, "0 again: refused, and told why");

				/* a program sets the frequency (0xEA, Hz) and gives it back (0xEB) */
				{
					static const uint8_t iss[5] = { 0xEA, 0x08, 0xB1, 0x25, 0x28 }, gives[1] = { 0xEB }, far[5] = { 0xEA, 0x3B, 0x9A, 0xCA, 0 };   /* 145.827112 */
					const uint32_t f = 14582711u;
					uint32_t t0 = tx_count;
#define PHONE_HARD(b) do { uint8_t w_[16] = { 0x52, H_TO, 0, FEND, 6 }; memcpy(w_ + 5, b, sizeof(b)); w_[5 + sizeof(b)] = FEND; to_radio(w_, 6 + sizeof(b)); } while (0)
					APP_USER.key(KEY_0);
					CHECK(phone_may() && s_freq == 14480000u, "allowed on 144.800");
					saves = 0;
					PHONE_HARD(iss);
					noise_ms(100);
					CHECK(s_freq == f && probe_listen_f == f && src_now() == SRC_SET && s_keep.src == SRC_APRS, "listens there: %u", (unsigned)s_freq);
					phone_frame(text, text_n - 2u);
					noise_ms(1000);
					CHECK(tx_count == t0 && s_pwhy == NO_KEY0, "0 was for 144.800, not for it");
					APP_USER.key(KEY_0);
					CHECK(phone_may() && !strcmp(s_note, "BT TX ON 145.827"), "0 there (%s)", s_note);
					phone_frame(text, text_n - 2u);
					PHONE_HARD(gives);               /* at once behind it: the packet goes out first, and there */
					phone_frame(text, text_n - 2u);  /* and this one is for 144.800 */
					noise_ms(20);
					CHECK(s_freq == f && s_ask, "the new frequency waits for the packet");
					noise_ms(5000);
					CHECK(tx_count == t0 + 1u && tx_vfo.freq == f && !memcmp(&gVfo, &mine, sizeof mine), "sent on it: %u, %u", (unsigned)(tx_count - t0), (unsigned)tx_vfo.freq);
					CHECK(s_freq == 14480000u && !s_set && !phone_may() && (s_pout & 15u) == (P_SENT << 2 | P_REFUSED), "then back, where 0 is needed again");
					PHONE_HARD(far);
					noise_ms(50);
					CHECK(s_freq == 14480000u && !strcmp(s_note, "SET: 130-520 MHZ ONLY"), "1000 MHz: no");

					PHONE_HARD(iss);                 /* the user's keys count more */
					noise_ms(50);
					CHECK(s_freq == f, "set again");
					APP_USER.key(KEY_UP);
					CHECK(!s_set && s_freq == 14480000u && s_keep.src == SRC_APRS, "UP: back to the user's");

					host_kiss(0x06, iss, 5);         /* the PC asked for the frequency, so it may transmit there */
					host_kiss(0x00, five[0], five_n);
					noise_ms(4000);
					CHECK(tx_count == t0 + 2u && tx_vfo.freq == f && s_freq == f, "the cable sends where it set it");
					phone_frame(text, text_n - 2u);
					noise_ms(1000);
					CHECK(tx_count == t0 + 2u && s_pwhy == NO_KEY0, "the phone not");
					host_kiss(0x06, gives, 1);
					noise_ms(200);
					CHECK(s_freq == 14480000u, "the cable gives it back");

					saves = 0;
					PHONE_HARD(iss);                 /* the phone goes: its frequency too */
					noise_ms(50);
					CHECK(s_freq == f && !saves, "nothing of it saved");
					disconnected();
					noise_ms(50);
					CHECK(s_freq == 14480000u && !s_set, "over with the phone");
					phone_in();                      /* one that kept the table of 0.93: 9 turns the packets on, and they come from 8 */
					ASK(0x12, 9, 0, 1, 0);           SAYS(0x13);
					CHECK(BLE_Listening(), "a phone with the old table");
					old_from = true;
					phone_n = 0;
					phone_kiss("D");
					noise_ms(3000);
					CHECK(phone_n > 60u, "gets its packets: %u", (unsigned)phone_n);
					phone_kiss("d");
					noise_ms(1000);
					old_from = false;
					disconnected();
					noise_ms(50);
					phone_in();
					ASK(0x12, H_CCCD, 0, 1, 0);
					noise_ms(50);
					CHECK(BLE_Listening(), "and a new one the new");
					phone_kiss("D");
					noise_ms(3000);
					phone_kiss("d");
				}
				gVfo = old;
			}
		}

		/* the phone out of range: whole frames are dropped, and what comes after is whole */
		con_ms = 0;
		phone_n = 0;
		before = BLE_Dropped();
		for (unsigned i = 0; i < 80; i++)
			kiss_send(text, text_n - 2u);
		m = 80u - (unsigned)(BLE_Dropped() - before);
		CHECK(m > 0 && m < 80u, "a full queue: %u taken", m);
		con_ms = 20;
		noise_ms(5000);
		memcpy(cable, phone, phone_n);
		cable_n = phone_n;
		CHECK(kiss_frames(text, text_n - 2u, &matching) == m && matching == m, "the others whole: %u of %u", matching, m);

		/* gone while the loop is held and the ring full: it still hears of the end */
		for (unsigned i = 0; i < 200; i++) {
			uint8_t p[31] = { HANDLE, 0x20, 27, 0, 23, 0, 4, 0, 0x52, H_TO, 0 };
			gBtRaw.acl(p, 31);
		}
		disconnected();
		noise_ms(50);
		CHECK(advertising && !BLE_Interval(), "gone with a full ring: to be found again");
		phone_in();
		ASK(0x12, H_CCCD, 0, 1, 0);
		noise_ms(50);

		/* gone and back, V/M off and on, kept over EXIT */
		disconnected();
		noise_ms(50);
		CHECK(advertising && !BLE_Listening() && !BLE_Interval(), "gone: to be found again");
		phone_in();
		APP_USER.key(KEY_VM);
		CHECK(!s_bt && !linked && !advertising && !memcmp(&gBtRaw, &none, sizeof none), "V/M: off, the phone told");
		before = s_frames;
		noise_ms(300);
		play(text, text_n, 30, 4);
		noise_ms(100);
		CHECK(s_frames == before + 1u && !s_rst, "receiving goes on");
		noise_ms(6000);
		APP_USER.key(KEY_VM);
		noise_ms(6000);
		APP_USER.leave();
		CHECK(!s_bt && !advertising && !memcmp(&gBtRaw, &none, sizeof none) && dac_as_it_was(), "leave: Bluetooth given back");
		APP_USER.enter();
		CHECK(s_bt && advertising && !s_why && !s_btx, "opened again: on, the phone may not transmit");
		APP_USER.tick(true);
		APP_USER.key(KEY_VM);
		noise_ms(300);
		con_ms = 0;

		/* 0.96: 0 held: the leave to transmit kept, for one frequency of the user's own */
		{
#define REOPEN() do { noise_ms(6000); APP_USER.leave(); APP_USER.enter(); APP_USER.tick(true); noise_ms(100); } while (0)
			const uint8_t src0 = s_keep.src;
			const uint32_t typed0 = s_keep.typed, f0 = gVfo.freq;
			uint32_t old[3], n0, f;
			APP_USER.key(KEY_0);
			CHECK(!phone_may() && !s_hold, "Bluetooth off: nothing to allow");
			APP_USER.key(KEY_VM);
			noise_ms(100);
			CHECK(s_bt && !phone_may() && !s_keep.txf, "Bluetooth on: not allowed");
			/* an ordinary press, 1.5 s: not kept */
			in_held = INPUT_BIT(KEY_0);
			APP_USER.key(KEY_0);
			noise_ms(1500);
			in_held = 0;
			noise_ms(3000);
			CHECK(phone_may() && s_btx && !s_keep.txf, "1.5 s: until the app closes");
			REOPEN();
			CHECK(s_bt && !phone_may(), "opened again: not allowed");
			/* held */
			in_held = INPUT_BIT(KEY_0);
			APP_USER.key(KEY_0);
			noise_ms(2500);
			CHECK(phone_may() && s_keep.txf == s_freq && !s_btx && !strncmp(s_note, "TX KEPT ", 8), "held: kept (%s)", s_note ? s_note : "");
			in_held = 0;
			noise_ms(8000);
			for (unsigned i = 0; i < 300 && !strstr(s_m->shown[1], "TX ON"); i++)
				noise_ms(50);
			CHECK(strstr(s_m->shown[1], " TX ON ") && strlen(s_m->shown[1]) <= 21u && s_m->shown_c[0] == COLOR_TX && s_m->shown_c[1] == COLOR_TX, "shown: %s", s_m->shown[1]);
			f = s_freq;
			REOPEN();
			CHECK(s_freq == f && phone_may() && !s_btx, "opened again: allowed");
			/* elsewhere not, back again */
			APP_USER.key(KEY_UP);
			CHECK(s_freq != f && !phone_may(), "another source: not allowed");
			for (unsigned i = 0; i < 3 && s_freq != f; i++)
				APP_USER.key(KEY_UP);
			CHECK(s_freq == f && phone_may(), "back: allowed");
			/* a program moves the radio away: not there; and it can't bring it to the kept one either */
			s_set = f + 2500u, s_set_phone = true, tune();
			CHECK(!phone_may(), "a program's frequency: not allowed");
			s_set = 0, tune();
			APP_USER.key(KEY_UP);
			s_set = f, s_set_phone = true, tune();
			CHECK(s_freq == f && !phone_may(), "the kept one, but a program's choice: not allowed");
			/* held there: for now only */
			in_held = INPUT_BIT(KEY_0);
			APP_USER.key(KEY_0);
			noise_ms(20);
			s_set = f + 2500u, s_btx_f = f + 2500u, tune();
			s_set_phone = false;
			noise_ms(2500);
			CHECK(phone_may() && s_keep.txf == f && !strncmp(s_note, "NOT KEPT", 8), "held on a program's: not kept (%s)", s_note ? s_note : "");
			in_held = 0;
			noise_ms(20);
			/* off is off, for the kept one too */
			APP_USER.key(KEY_0);
			CHECK(!phone_may() && !s_keep.txf, "0 again: off, and nothing kept");
			s_set = 0, tune();
			for (unsigned i = 0; i < 3 && s_freq != f; i++)
				APP_USER.key(KEY_UP);
			CHECK(!phone_may(), "nowhere");
			REOPEN();
			CHECK(!phone_may() && !s_keep.txf, "nor after the next opening");
			/* let go while the loop was held: not taken for a long press */
			in_held = INPUT_BIT(KEY_0);
			APP_USER.key(KEY_0);
			noise_ms(200);
			clock_n += WIRE_RATE * 5u;
			s_t = SYSTEM_Raw();
			APP_USER.tick(false);
			in_held = 0;
			noise_ms(500);
			CHECK(!s_keep.txf && phone_may(), "5 s in one step are not a hold");
			APP_USER.key(KEY_0);
			/* settings of 0.95 */
			noise_ms(6000);
			n0 = store_n;
			CHECK(n0 == sizeof(Keep_t) && offsetof(Keep_t, txf) == 8u, "the layout: %u", (unsigned)n0);
			APP_USER.leave();
			memcpy(old, store, sizeof old);
			store_n = 8;
			APP_USER.enter();
			CHECK(s_bt && !s_keep.txf && !memcmp(&s_keep, old, 8), "the settings of 0.95 taken over");
			APP_USER.tick(true);
			noise_ms(6000);
			CHECK(s_keep.typed == typed0 && gVfo.freq == f0, "the typed one and the VFO as they were");
			for (unsigned i = 0; i < 3 && s_keep.src != src0; i++)
				APP_USER.key(KEY_UP);
			APP_USER.key(KEY_VM);
			noise_ms(6000);
		}

		/* 0.93: BLUETOOTH on in the menu: the system's link ended at the start, but not under somebody's hands */
		APP_USER.leave();
		CHECK(!link_ends, "nothing to end with the menu's Bluetooth off");
		gMonBt = 1;
		sys_link = true;
		APP_USER.enter();
		CHECK(!sys_link && link_ends == 1 && !s_remote && !s_why, "the system's link ended");
		noise_ms(300);
		APP_USER.leave();
		sys_link = sys_phone = true;
		APP_USER.enter();
		CHECK(sys_link && link_ends == 1 && s_remote && !s_why, "the remote control kept");
		noise_ms(9000);
		APP_USER.leave();
		sys_phone = false;
		gMonBt = 0;
		APP_USER.enter();
		CHECK(!s_remote && link_ends == 1, "off again");
		noise_ms(300);
	}

	/* a recording, if given */
	if (argc > 1) {
		FILE *in = fopen(argv[1], "rb");
		int16_t b[4096];
		size_t got;
		if (!in) {
			printf("can't open %s\n", argv[1]);
			return 2;
		}
		cable_n = 0;
		s_frames = 0;
		while ((got = fread(b, 2, 4096, in)) > 0)
			for (size_t k = 0; k < got; k++)
				wire(b[k]);
		fclose(in);
		printf("%s: %u KISS frames, %u heard\n", argv[1], kiss_frames(0, 0, &matching), (unsigned)s_frames);
	}

	/* no memory: said, and nothing written through a null pointer */
	APP_USER.leave();
	no_mem = true;
	APP_USER.enter();
	CHECK(s_why && !strcmp(s_why, "NO MEMORY"), "no memory");
	APP_USER.tick(true);
	APP_USER.tick(false);
	APP_USER.key(KEY_0);
	APP_USER.key(KEY_UP);
	CHECK(APP_USER.key(KEY_ACT_EXIT) == APPS_EXIT, "EXIT leaves");
	APP_USER.leave();
	no_mem = false;
	APP_USER.enter();
	CHECK(!s_why, "opened again");

	/* leave */
	APP_USER.key(KEY_MENU);
	APP_USER.leave();
	CHECK(!streaming && !pin_claimed && !serial_claimed && dac_as_it_was(), "leave: stream stopped, pin and cable given back");
	CHECK(reg2b == 0x0011u && !probing, "leave: REG_2B %04X, receiver back", reg2b);

	printf(fails ? "FAIL (%d)\n" : "PASS\n", fails);
	return fails ? 1 : 0;
}
