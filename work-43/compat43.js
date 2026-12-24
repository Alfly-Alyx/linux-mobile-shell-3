// Button actions in the installed GNOME Mobile 43 fork use Clutter.Gesture.
const Clutter = imports.gi.Clutter;
function releaseButton(button) {
    if (!button) return;
    for (const action of button.get_actions()) {
        if (typeof action.set_state === 'function' && Clutter.GestureState)
            action.set_state(Clutter.GestureState.CANCELLED);
    }
    button.fake_release?.();
}
