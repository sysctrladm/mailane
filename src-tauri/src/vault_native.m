#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#include <mach/mach_time.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <math.h>
static atomic_bool pending = false;
static atomic_bool shutting_down = false;
// The sleep markers are written only by main-queue workspace observers.
static double sleep_started = -1.0;
static double sleep_idle = 0.0;
static _Atomic(double) wake_idle = 0.0;

double mailane_continuous_seconds(void) {
    mach_timebase_info_data_t info;
    mach_timebase_info(&info);
    return (double)mach_continuous_time() * (double)info.numer / (double)info.denom / 1e9;
}
static double physical_idle(void) {
    // HID input excludes synthetic events from Mailane or other applications.
    return CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateHIDSystemState,kCGAnyInputEventType);
}
void mailane_lock_observe(void) { @autoreleasepool {
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillPowerOffNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&shutting_down,true);}];
    [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsLocked" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillSleepNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){
        (void)n;
        sleep_started = mailane_continuous_seconds();
        sleep_idle = physical_idle();
        atomic_store(&pending,true);
    }];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceDidWakeNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){
        (void)n;
        if (sleep_started >= 0.0) {
            // Wake input may reset HID idle before the Rust monitor runs.
            atomic_store(&wake_idle, sleep_idle + fmax(0.0, mailane_continuous_seconds() - sleep_started));
            sleep_started = -1.0;
        }
    }];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
} }
int mailane_lock_pending(void) { return atomic_exchange(&pending,false); }
double mailane_idle_seconds(void) { return fmax(physical_idle(), atomic_exchange(&wake_idle,0.0)); }
int mailane_shutdown_pending(void) { return atomic_load(&shutting_down); }
