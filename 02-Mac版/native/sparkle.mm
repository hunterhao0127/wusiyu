#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>
#include <node_api.h>

@interface WusiyuUpdaterDelegate : NSObject <SPUUpdaterDelegate>
@end

static SPUStandardUpdaterController *controller;
static WusiyuUpdaterDelegate *updaterDelegate;
static napi_env callbackEnv;
static napi_ref fallback;

@implementation WusiyuUpdaterDelegate
- (void)updater:(SPUUpdater *)updater
    didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)updateCheck
    error:(NSError *)error {
    if (![error.domain isEqualToString:SUSparkleErrorDomain] ||
        (error.code != SUAppcastError && error.code != SUAppcastParseError)) return;

    napi_handle_scope scope;
    if (napi_open_handle_scope(callbackEnv, &scope) != napi_ok) return;
    napi_value fn, receiver;
    if (napi_get_reference_value(callbackEnv, fallback, &fn) == napi_ok &&
        napi_get_global(callbackEnv, &receiver) == napi_ok) {
        napi_make_callback(callbackEnv, nullptr, receiver, fn, 0, nullptr, nullptr);
    }
    napi_close_handle_scope(callbackEnv, scope);
}
@end

static napi_value Start(napi_env env, napi_callback_info info) {
    if (controller) return nullptr;

    size_t argc = 1;
    napi_value callback;
    if (napi_get_cb_info(env, info, &argc, &callback, nullptr, nullptr) != napi_ok ||
        argc != 1 || napi_create_reference(env, callback, 1, &fallback) != napi_ok) {
        napi_throw_type_error(env, nullptr, "Expected a fallback callback");
        return nullptr;
    }
    callbackEnv = env;
    updaterDelegate = [WusiyuUpdaterDelegate new];
    controller = [[SPUStandardUpdaterController alloc]
        initWithStartingUpdater:NO updaterDelegate:updaterDelegate userDriverDelegate:nil];

    NSError *error;
    if (![controller.updater startUpdater:&error]) {
        controller = nil;
        updaterDelegate = nil;
        napi_delete_reference(env, fallback);
        napi_throw_error(env, nullptr, error.localizedDescription.UTF8String);
    }
    return nullptr;
}

static napi_value Check(napi_env env, napi_callback_info info) {
    BOOL available = controller.updater.canCheckForUpdates;
    if (available) [controller checkForUpdates:nil];

    napi_value result;
    napi_get_boolean(env, available, &result);
    return result;
}

static napi_value Init(napi_env env, napi_value exports) {
    const napi_property_descriptor methods[] = {
        {"start", nullptr, Start, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"check", nullptr, Check, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    napi_define_properties(env, exports, 2, methods);
    return exports;
}

NAPI_MODULE(sparkle, Init)
