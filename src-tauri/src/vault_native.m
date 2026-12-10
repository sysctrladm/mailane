#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <IOKit/IOKitLib.h>
#include <mach/mach_time.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <math.h>
static atomic_bool pending = false;
static atomic_bool shutting_down = false;
// The sleep markers are written only by main-queue workspace observers.
static double sleep_started = -1.0;
static double sleep_idle = 0.0;
static _Atomic(double) wake_idle = 0.0;

// Keep only an enabled, unlocked security timer eligible to execute during
// App Nap. This activity allows idle system sleep and never wakes the Mac.
static id idle_monitor_activity = nil;
void mailane_idle_monitor_active(int active) { @autoreleasepool {
    NSProcessInfo *process = [NSProcessInfo processInfo];
    @synchronized (process) {
        if (active && !idle_monitor_activity) {
            idle_monitor_activity = [process beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep
                reason:@"Mailane automatic vault locking"];
        } else if (!active && idle_monitor_activity) {
            [process endActivity:idle_monitor_activity];
            idle_monitor_activity = nil;
        }
    }
} }

double mailane_continuous_seconds(void) {
    mach_timebase_info_data_t info;
    mach_timebase_info(&info);
    return (double)mach_continuous_time() * (double)info.numer / (double)info.denom / 1e9;
}
// Source IDs: 0 = unavailable, 1 = IOHIDSystem, 2 = CoreGraphics, 3 = wake.
// HIDIdleTime is nanoseconds since physical input, independent of WebView focus,
// sync traffic and synthetic application events. Read a fresh registry snapshot.
static double hid_idle(void) {
    CFMutableDictionaryRef matching = IOServiceMatching("IOHIDSystem");
    if (!matching) return -1.0;
    io_service_t service = IOServiceGetMatchingService(kIOMainPortDefault, matching);
    if (!service) return -1.0;
    CFTypeRef value = IORegistryEntryCreateCFProperty(service, CFSTR("HIDIdleTime"), kCFAllocatorDefault, 0);
    IOObjectRelease(service);
    int64_t nanos = -1;
    if (value) {
        if (CFGetTypeID(value) == CFNumberGetTypeID()) {
            if (!CFNumberGetValue((CFNumberRef)value, kCFNumberSInt64Type, &nanos)) nanos = -1;
        }
        CFRelease(value);
    }
    return nanos >= 0 ? (double)nanos / 1e9 : -1.0;
}
static double graphics_idle(void) {
    // Query actual input types rather than all CG events (which may include
    // non-input activity). The most recent valid input determines inactivity.
    const CGEventType types[] = {kCGEventKeyDown, kCGEventKeyUp, kCGEventFlagsChanged,
        kCGEventMouseMoved, kCGEventLeftMouseDown, kCGEventLeftMouseUp,
        kCGEventRightMouseDown, kCGEventRightMouseUp, kCGEventOtherMouseDown,
        kCGEventOtherMouseUp, kCGEventLeftMouseDragged, kCGEventRightMouseDragged,
        kCGEventOtherMouseDragged, kCGEventScrollWheel};
    double idle = INFINITY;
    for (size_t i = 0; i < sizeof(types) / sizeof(types[0]); i++) {
        double sample = CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateHIDSystemState, types[i]);
        if (isfinite(sample) && sample >= 0.0) idle = fmin(idle, sample);
    }
    return isfinite(idle) ? idle : -1.0;
}
static double physical_idle(int *source) {
    double idle = hid_idle();
    if (idle >= 0.0) { *source = 1; return idle; }
    idle = graphics_idle();
    *source = idle >= 0.0 ? 2 : 0;
    return idle;
}
void mailane_lock_observe(void) { @autoreleasepool {
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillPowerOffNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&shutting_down,true);}];
    [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsLocked" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillSleepNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){
        (void)n;
        sleep_started = mailane_continuous_seconds();
        int source = 0;
        sleep_idle = physical_idle(&source);
        atomic_store(&pending,true);
    }];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceDidWakeNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){
        (void)n;
        if (sleep_started >= 0.0) {
            // Wake input may reset HID idle before the Rust monitor runs.
            atomic_store(&wake_idle, fmax(0.0, sleep_idle) + fmax(0.0, mailane_continuous_seconds() - sleep_started));
            sleep_started = -1.0;
        }
    }];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
} }
int mailane_lock_pending(void) { return atomic_exchange(&pending,false); }
double mailane_idle_seconds(int *source) {
    double idle = physical_idle(source);
    double wake = atomic_exchange(&wake_idle,0.0);
    if (wake > 0.0 && wake > idle) { *source = 3; return wake; }
    return idle;
}
int mailane_shutdown_pending(void) { return atomic_load(&shutting_down); }
