#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <Security/Security.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <CoreGraphics/CoreGraphics.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <string.h>
static atomic_bool pending = false;
static NSMutableDictionary *query(const char *identifier) {
    return [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
      (__bridge id)kSecAttrService:@"Mailane - Vault Unlock",
      (__bridge id)kSecAttrAccount:[NSString stringWithUTF8String:identifier],
      (__bridge id)kSecUseDataProtectionKeychain:@YES} mutableCopy];
}
// Only used to retire the legacy v0.4.0–0.4.2 enrollment, never for new unlocks.
int mailane_touch_delete(const char *identifier) { @autoreleasepool { OSStatus s=SecItemDelete((__bridge CFDictionaryRef)query(identifier));return s==errSecItemNotFound?0:s; } }
void mailane_lock_observe(void) { @autoreleasepool {
    [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsLocked" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillSleepNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){(void)n;atomic_store(&pending,true);}];
} }
int mailane_lock_pending(void) { return atomic_exchange(&pending,false); }
double mailane_idle_seconds(void) { return CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState,kCGAnyInputEventType); }
