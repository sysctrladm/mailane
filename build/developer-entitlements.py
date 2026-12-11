#!/usr/bin/env python3
"""Generate only Mailane's required entitlements from an Apple-issued profile."""
import datetime
import fnmatch
import plistlib
import sys
from pathlib import Path


def entitlements(profile, now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    expires = profile['ExpirationDate']
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=datetime.timezone.utc)
    if expires <= now:
        raise ValueError('Apple provisioning profile has expired')
    teams = profile['TeamIdentifier']
    if len(teams) != 1 or not teams[0].isalnum():
        raise ValueError('Expected one Apple Team ID')
    team = teams[0]
    app_id = team + '.ir.rootprompt.mailane'
    allowed = profile['Entitlements']
    if allowed.get('com.apple.application-identifier') != app_id:
        raise ValueError('Use an explicit macOS profile for ir.rootprompt.mailane')
    if allowed.get('com.apple.developer.team-identifier', team) != team:
        raise ValueError('Profile Team ID mismatch')
    if allowed.get('get-task-allow') or allowed.get('com.apple.security.get-task-allow') or profile.get('ProvisionedDevices'):
        raise ValueError('Use a distribution profile, not a development profile')
    result = {'com.apple.application-identifier': app_id,
              'com.apple.developer.team-identifier': team}
    # The application identifier itself supplies the default access group.
    # Claim the explicit group only if the profile authorizes it.
    if any(fnmatch.fnmatchcase(app_id, pattern) for pattern in allowed.get('keychain-access-groups', [])):
        result['keychain-access-groups'] = [app_id]
    return result


if __name__ == '__main__':
    with open(sys.argv[1], 'rb') as f:
        profile = plistlib.load(f)
    Path(sys.argv[2]).write_bytes(plistlib.dumps(entitlements(profile)))
