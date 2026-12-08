#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <Security/Security.h>
#import <Security/SecTask.h>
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
// Read the running process's signed entitlement, not a source plist. No item is created.
int mailane_touch_status(void) { @autoreleasepool {
    SecTaskRef task=SecTaskCreateFromSelf(NULL);
    if(!task) return errSecMissingEntitlement;
    CFTypeRef appID=SecTaskCopyValueForEntitlement(task,CFSTR("com.apple.application-identifier"),NULL);
    BOOL hasID=appID && CFGetTypeID(appID)==CFStringGetTypeID() && CFStringGetLength((CFStringRef)appID)>0;
    if(appID)CFRelease(appID);
    CFRelease(task);
    // Mailane's signed distribution uses its explicit application identifier as the default group.
    if(!hasID)return errSecMissingEntitlement;
    LAContext *c=[LAContext new];
    return [c canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:NULL] ? errSecSuccess : errSecNotAvailable;
} }
int mailane_touch_delete(const char *identifier) { @autoreleasepool { OSStatus s=SecItemDelete((__bridge CFDictionaryRef)query(identifier));return s==errSecItemNotFound?0:s; } }
int mailane_touch_put(const char *identifier,const unsigned char *key) { @autoreleasepool {
    OSStatus availability=mailane_touch_status();if(availability!=errSecSuccess)return availability;
    CFErrorRef error=NULL;
    SecAccessControlRef acl=SecAccessControlCreateWithFlags(NULL,kSecAttrAccessibleWhenUnlockedThisDeviceOnly,kSecAccessControlBiometryCurrentSet,&error);
    if (!acl) {if(error) CFRelease(error);return errSecParam;}
    NSMutableDictionary *q=query(identifier);q[(__bridge id)kSecAttrAccessControl]=(__bridge id)acl;
    q[(__bridge id)kSecValueData]=[NSData dataWithBytes:key length:32];
    q[(__bridge id)kSecAttrLabel]=@"Mailane - Vault Unlock";
    OSStatus s=SecItemAdd((__bridge CFDictionaryRef)q,NULL);CFRelease(acl);return s;
} }
int mailane_touch_get(const char *identifier,unsigned char *key) { @autoreleasepool {
    LAContext *context=[LAContext new];context.localizedReason=@"Unlock Mailane's credential vault";context.localizedFallbackTitle=@"";context.touchIDAuthenticationAllowableReuseDuration=0;
    NSMutableDictionary *q=query(identifier);q[(__bridge id)kSecUseAuthenticationContext]=context;
    q[(__bridge id)kSecReturnData]=@YES;q[(__bridge id)kSecMatchLimit]=(__bridge id)kSecMatchLimitOne;
    CFTypeRef result=NULL;OSStatus s=SecItemCopyMatching((__bridge CFDictionaryRef)q,&result);
    if(s==errSecSuccess){NSData *d=(__bridge NSData *)result;if(d.length==32)memcpy(key,d.bytes,32);else s=errSecDecode;}
    if(result)CFRelease(result);[context invalidate];return s;
} }
void mailane_lock_observe(void) { @autoreleasepool {
    [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsLocked" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceWillSleepNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){atomic_store(&pending,true);}];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *n){atomic_store(&pending,true);}];
} }
int mailane_lock_pending(void) { return atomic_exchange(&pending,false); }
double mailane_idle_seconds(void) { return CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState,kCGAnyInputEventType); }
