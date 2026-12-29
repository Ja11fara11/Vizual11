#import <AVFoundation/AVFoundation.h>
#include "LiveInput.h"
#include <juce_events/juce_events.h>

// macOS would also ask when the input is opened. But then the app stands still until the answer, and after a no it hears only silence.
void LiveInput::ask (std::function<void (bool)> then)
{
    const auto status = [AVCaptureDevice authorizationStatusForMediaType: AVMediaTypeAudio];
    if (status != AVAuthorizationStatusNotDetermined) { then (status == AVAuthorizationStatusAuthorized); return; }
    [AVCaptureDevice requestAccessForMediaType: AVMediaTypeAudio completionHandler: ^(BOOL allowed)
    {
        juce::MessageManager::callAsync ([then, allowed] { then (allowed); });
    }];
}
