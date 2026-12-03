---
name: device-status
description: Answer questions about this machine's battery, charging, Bluetooth, Wi-Fi, uptime, disk and memory from one exact command each, read correctly. Use when they ask "am I charging", "am I plugged in", "is bluetooth on", "what am I connected to", "how long has it been on".
triggers: charging, plugged in, battery, power coming in, bluetooth, am i connected, uptime, how long has it been on, which wifi, disk space, storage left, memory usage, ram usage
argument-hint: <what to check>
aliases: device status, status check, battery check
---
# Device status

Check this on their machine and answer it exactly: $ARGUMENTS

Run ONE command for the question, read the numbers, answer in one or two lines. Never answer from a guess or from an earlier turn: the state changes, so look every time they ask, even if they asked a minute ago.

## Charging is not plugged in

"Plugged in" = the charger is connected. "Charging" = energy is going INTO the battery right now. They are different questions and the second is the one people mean. A Mac or laptop held at a charge limit, or full, is plugged in and NOT charging.

Linux (this includes the Asahi MacBook, whose supplies are macsmc-ac and macsmc-battery):

    for p in /sys/class/power_supply/*; do echo "$p type=$(cat $p/type) status=$(cat $p/status 2>/dev/null) online=$(cat $p/online 2>/dev/null) capacity=$(cat $p/capacity 2>/dev/null) current_now=$(cat $p/current_now 2>/dev/null) voltage_now=$(cat $p/voltage_now 2>/dev/null)"; done

Read it like this:
- Mains/USB `online=1` -> plugged in. `online=0` -> on battery.
- Battery `status=Charging` and `current_now` above 0 -> charging, at that rate.
- `status=Full` -> plugged in, full, not charging. Say "Full - plugged in, so nothing needs to go in."
- `status=Not charging` with the charger online -> held back (a charge limit or a weak charger). Say that, with the percentage.
- `status=Discharging` while `online=1` -> the charger cannot keep up. Say so: it is a real problem.
- "Is power coming in?" `online=1` only means a charger is DETECTED, not that power flows; nothing here measures the charger itself. So never answer "yes" from `online`. Discharging means: none, or not enough. Give the drain in watts (current_now x voltage_now, both in micro-units: 726000 and 12183000 is 8.8 W) and say to check the charger and cable (a phone charger or a worn cable does this).
`upower -i $(upower -e | grep -i bat)` gives the same as words (state, percentage, time to full/empty) when they want a time estimate.

Windows:

    Get-CimInstance -Namespace root/wmi -ClassName BatteryStatus | Select-Object PowerOnline, Charging, Discharging, ChargeRate, RemainingCapacity

`PowerOnline` is plugged in; `Charging` is charging. Add the percentage from `(Get-CimInstance Win32_Battery).EstimatedChargeRemaining`.

## Bluetooth

- Linux: `bluetoothctl show | grep -E "Powered|Name"; bluetoothctl devices Connected`. `Powered: no` means Bluetooth is off - say so and that `bluetoothctl power on` turns it on. An empty Connected list means nothing is connected.
- Windows: `Get-PnpDevice -Class Bluetooth -Status OK | Select-Object FriendlyName` lists what is paired and working; whether a headset is in use shows under `Get-PnpDevice -Class AudioEndpoint -Status OK`.

## The rest

- Wi-Fi / network: Linux `nmcli -t -f DEVICE,TYPE,STATE,CONNECTION device`; Windows `Get-NetAdapter | Where-Object Status -eq Up`. Name the network they are on.
- Uptime: Linux `uptime -p` (give it in days AND hours: "8 days, 3 hours"); Windows `(Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime`. On Windows, Fast Startup means "Shut down" does not reset it - only Restart does; say that if the number looks too big.
- Disk: Linux `df -h /`; Windows `Get-PSDrive C`. Answer with free space and the percent used.
- Memory: Linux `free -h`; the "available" column is what is free to use, not "free".

## Answer

The answer first, in plain words, then the number it came from: "Not charging - it's plugged in but full (100%)." If they push back ("but is power coming in?"), they mean the rate: give `current_now` or ChargeRate, not the same sentence again.
