#ifndef MAILANE_VAULT_IDLE_H
#define MAILANE_VAULT_IDLE_H
#include <stdbool.h>
#include <math.h>

// Pure monotonic clock policy. The native bridge serializes access with a mutex.
// Once the deadline is reached, returning input cannot renew the expired session.
typedef struct {
    double last_activity;
    double limit;
    bool expired;
} MailaneIdleClock;

static inline void mailane_idle_reset(MailaneIdleClock *clock, double now, double limit) {
    clock->last_activity = now;
    clock->limit = limit;
    clock->expired = false;
}
static inline double mailane_idle_elapsed(MailaneIdleClock *clock, double now) {
    double idle = fmax(0.0, now - clock->last_activity);
    if (clock->limit > 0.0 && idle >= clock->limit) clock->expired = true;
    return clock->expired ? fmax(idle, clock->limit) : idle;
}
static inline void mailane_idle_input(MailaneIdleClock *clock, double now) {
    (void)mailane_idle_elapsed(clock, now);
    if (!clock->expired) clock->last_activity = now;
}
#endif
