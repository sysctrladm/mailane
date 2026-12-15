#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#include <mach/mach_time.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <math.h>
#include <pthread.h>
#include "vault_idle.h"
static atomic_bool pending = false;
static atomic_bool shutting_down = false;
// Only local AppKit events can renew this clock. No global input hook or
// Accessibility/Input Monitoring permission is needed.
static pthread_mutex_t idle_mutex = PTHREAD_MUTEX_INITIALIZER;
static MailaneIdleClock app_idle = {0};
static atomic_bool app_active = false;
static atomic_bool app_minimized = false;
static id local_input_monitor = nil;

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
// Called at unlock or when the timeout preference actually changes, not on sync.
void mailane_idle_configure(uint64_t minutes) {
    pthread_mutex_lock(&idle_mutex);
    mailane_idle_reset(&app_idle, mailane_continuous_seconds(), (double)minutes * 60.0);
    pthread_mutex_unlock(&idle_mutex);
}
void mailane_input_observe(void) { @autoreleasepool {
    if (local_input_monitor) return;
    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    atomic_store(&app_active, [NSApp isActive]);
    [center addObserverForName:NSApplicationDidBecomeActiveNotification object:NSApp queue:nil usingBlock:^(NSNotification *n){(void)n;atomic_store(&app_active,true);}];
    [center addObserverForName:NSApplicationDidResignActiveNotification object:NSApp queue:nil usingBlock:^(NSNotification *n){(void)n;atomic_store(&app_active,false);}];
    [center addObserverForName:NSWindowDidMiniaturizeNotification object:nil queue:nil usingBlock:^(NSNotification *n){(void)n;atomic_store(&app_minimized,true);}];
    [center addObserverForName:NSWindowDidDeminiaturizeNotification object:nil queue:nil usingBlock:^(NSNotification *n){(void)n;atomic_store(&app_minimized,false);}];
    NSEventMask mask = NSEventMaskKeyDown | NSEventMaskKeyUp | NSEventMaskFlagsChanged |
        NSEventMaskLeftMouseDown | NSEventMaskLeftMouseUp | NSEventMaskRightMouseDown |
        NSEventMaskRightMouseUp | NSEventMaskOtherMouseDown | NSEventMaskOtherMouseUp |
        NSEventMaskMouseMoved | NSEventMaskLeftMouseDragged | NSEventMaskRightMouseDragged |
        NSEventMaskOtherMouseDragged | NSEventMaskScrollWheel | NSEventMaskGesture |
        NSEventMaskMagnify | NSEventMaskRotate | NSEventMaskSwipe;
    local_input_monitor = [NSEvent addLocalMonitorForEventsMatchingMask:mask handler:^NSEvent *(NSEvent *event) {
        // Ignore pointer movement outside our windows and inertial scrolling.
        if (event.type == NSEventTypeMouseMoved && (![NSApp isActive] || !event.window)) return event;
        if (event.type == NSEventTypeScrollWheel && event.momentumPhase != NSEventPhaseNone) return event;
        pthread_mutex_lock(&idle_mutex);
        mailane_idle_input(&app_idle, mailane_continuous_seconds());
        pthread_mutex_unlock(&idle_mutex);
        return event;
    }];
} }
void mailane_lock_observe(void) { @autoreleasepool {
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillPowerOffNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&shutting_down,true);}];
    [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsLocked" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillSleepNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
} }
int mailane_lock_pending(void) { return atomic_exchange(&pending,false); }
double mailane_idle_seconds(int *source) {
    pthread_mutex_lock(&idle_mutex);
    double idle = mailane_idle_elapsed(&app_idle, mailane_continuous_seconds());
    pthread_mutex_unlock(&idle_mutex);
    *source = atomic_load(&app_minimized) ? 8 : (atomic_load(&app_active) ? 5 : 7);
    return idle;
}
int mailane_shutdown_pending(void) { return atomic_load(&shutting_down); }

// Direct user-requested preview of the macOS system alert. Not used for mail
// delivery, which must respect Notification Center's permission and Focus policy.
void mailane_preview_system_alert(void) {
    if ([NSThread isMainThread]) {
        NSBeep();
    } else {
        dispatch_sync(dispatch_get_main_queue(), ^{ NSBeep(); });
    }
}

// Resolve a fixed sound resource through the native main bundle, including
// when the signed app is running from a read-only mounted installer image.
int mailane_notification_resource_path(const char *filename, char *buffer, size_t capacity) {
    @autoreleasepool {
        if (!filename || !buffer || capacity == 0) return 0;
        NSString *name = [NSString stringWithUTF8String:filename];
        if (!name || name.length == 0 || ![name isEqualToString:name.lastPathComponent]) return 0;
        NSURL *url = [[NSBundle mainBundle] URLForResource:name withExtension:nil];
        return url.isFileURL && [url getFileSystemRepresentation:buffer maxLength:capacity];
    }
}
