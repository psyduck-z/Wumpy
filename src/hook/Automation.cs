using System.Text;
using System.Text.Json;
using System.Windows.Automation;

/// <summary>
/// Finding things on screen by their name, instead of guessing their pixel.
///
/// Reported after the first version shipped: "it keeps on missing the TO
/// fillin box, and keeps clicking the same place every time... don't
/// hardcode it."
///
/// Both halves of that have the same cause. A model reading a screenshot
/// that was scaled down to 1568px is estimating a coordinate, and an
/// estimate that is wrong is wrong identically every time it looks at the
/// same picture - so it misses, looks again, sees the same thing and misses
/// in exactly the same place. Nothing in a pixel loop breaks that cycle.
///
/// UI Automation does not estimate. Every control a Chromium page exposes
/// has a name, a role and a rectangle in real screen coordinates, so "the To
/// field" is a lookup rather than a guess. Measured on the live Gmail tab:
/// 971 elements in 256ms, 673 of them named.
///
/// It also answers the other request - "don't make it use MY cursor" -
/// because a control that supports the Invoke pattern can be pressed
/// directly. No pointer moves, nothing is taken away from the user's hand.
/// </summary>
internal static class UiTree
{
    /// <summary>
    /// The roles worth offering. A page has hundreds of Panes and Groups
    /// that exist only to hold other things, and listing them buries the
    /// handful of controls that can actually be used.
    /// </summary>
    private static readonly HashSet<string> Useful = new(StringComparer.Ordinal)
    {
        "Button", "Edit", "Hyperlink", "MenuItem", "TabItem", "CheckBox",
        "RadioButton", "ComboBox", "ListItem", "Document", "Text", "Tab", "SplitButton"
    };

    private sealed record Found(string Name, string Role, int X, int Y, int W, int H, bool Invokable);

    /// <summary>
    /// Wumpy's own process id, so its own windows can be told apart from the
    /// user's. Set from --grant-foreground, which the app already passes.
    /// </summary>
    public static uint Owner { get; set; }

    /// <summary>The last window we looked at that was not Wumpy's.</summary>
    private static IntPtr _lastForeign;

    /// <summary>Is this one of Wumpy's own windows?</summary>
    private static bool Ours(IntPtr hwnd)
    {
        if (Owner == 0 || hwnd == IntPtr.Zero) return false;
        GetWindowThreadProcessId(hwnd, out var pid);
        return pid == Owner;
    }

    /// <summary>
    /// The window a plan should act on - which is usually NOT the one in front.
    ///
    /// This is the bug that made the whole press-by-name feature look broken.
    /// The user summons the panel, types "go to my Gmail tab and click
    /// compose", and presses Enter: at that moment WUMPY has the foreground,
    /// so a lookup against the foreground window searches Wumpy's own
    /// transcript. From the log of a real attempt:
    ///
    ///   PRESS FAILED InvalidOperationException
    ///     name=UHJlc3MgIkluYm94IC0gemVjaGFyaWFoIg==  role=ListItem at=1698,547
    ///
    /// Decoded, that name is `Press "Inbox - zechariah"` - the text of
    /// Wumpy's own step card, at 1698,547, which is where the panel is. It
    /// found its own user interface and pressed that. The next attempt hit
    /// `element-vanished` for the same reason: the card re-rendered.
    ///
    /// The model was also handed those controls as "what is on screen" - 60
    /// of them, out of Wumpy's transcript - so it had no real names to use
    /// and fell back to estimating pixels off the screenshot, which is the
    /// ten-nudged-clicks loop in the same log. "It composed three things,
    /// didn't put anything inside the sender."
    ///
    /// So: never Wumpy. If the foreground belongs to this app, walk down the
    /// Z-order for the first real window underneath it, which is the one the
    /// user was in before they summoned the panel.
    /// </summary>
    private static IntPtr Target()
    {
        var fg = GetForegroundWindow();
        if (fg != IntPtr.Zero && !Ours(fg))
        {
            _lastForeign = fg;
            return fg;
        }

        for (var next = GetWindow(fg, GW_HWNDNEXT); next != IntPtr.Zero; next = GetWindow(next, GW_HWNDNEXT))
        {
            if (Ours(next) || !IsWindowVisible(next) || IsIconic(next)) continue;
            /* Tool windows are palettes and tooltips, not places to click. */
            if ((GetWindowLong(next, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) continue;
            if (GetWindowTextLength(next) == 0) continue;
            _lastForeign = next;
            return next;
        }

        /* Nothing underneath: the last real window we saw, or - if there has
           never been one - the foreground, even if that is Wumpy. Acting on
           the panel is wrong, and refusing to answer at all is worse. */
        if (_lastForeign != IntPtr.Zero && IsWindow(_lastForeign)) return _lastForeign;
        return fg;
    }

    /// <summary>The title of the window a plan would act on, for the report.</summary>
    public static string TargetTitle()
    {
        var hwnd = Target();
        if (hwnd == IntPtr.Zero) return string.Empty;
        var text = new StringBuilder(256);
        GetWindowText(hwnd, text, text.Capacity);
        return text.ToString();
    }

    /// <summary>True when the window in front belongs to Wumpy itself.</summary>
    public static bool ForegroundIsOurs() => Ours(GetForegroundWindow());

    /// <summary>
    /// The accessibility tree of the window to act on.
    ///
    /// Named for what it is rather than for the foreground, because those
    /// stopped being the same thing the moment this app grew a window of its
    /// own that takes the keyboard.
    /// </summary>
    private static AutomationElement? TargetTree()
    {
        var hwnd = Target();
        if (hwnd == IntPtr.Zero) return null;
        try { return AutomationElement.FromHandle(hwnd); }
        catch { return null; }
    }

    /// <summary>
    /// Bring the window whose title holds <paramref name="want"/> to the
    /// front, so a shortcut that follows (ctrl+t, ctrl+w) goes to it and to
    /// nothing else. The most recently used match, in z-order; never Wumpy.
    /// Replies `WINDOW ok title=..`, or FAILED with why.
    /// </summary>
    public static void Window(string want)
    {
        var fg = GetForegroundWindow();
        var first = fg == IntPtr.Zero ? IntPtr.Zero : GetWindow(fg, GW_HWNDFIRST);
        for (var next = first; next != IntPtr.Zero; next = GetWindow(next, GW_HWNDNEXT))
        {
            if (Ours(next) || !IsWindowVisible(next)) continue;
            if ((GetWindowLong(next, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) continue;
            var text = new StringBuilder(512);
            GetWindowText(next, text, text.Capacity);
            var title = text.ToString();
            if (title.Length == 0 || title.IndexOf(want, StringComparison.OrdinalIgnoreCase) < 0) continue;
            var won = Program.RaiseNow(next, 1500);
            if (won) _lastForeign = next;
            Console.WriteLine($"WINDOW {(won ? "ok" : "FAILED not-raised")} title={Encode(title)}");
            return;
        }
        Console.WriteLine($"WINDOW FAILED no-window {Encode(want)}");
    }

    private const uint GW_HWNDFIRST = 0;
    private const uint GW_HWNDNEXT = 2;
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x00000080;

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hWnd, uint command);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr hWnd, int index);

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "GetWindowTextLengthW")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "GetWindowTextW", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    private static List<Found> Collect(AutomationElement root, int limit, bool includeOffscreen = false)
    {
        var found = new List<Found>();
        AutomationElementCollection all;
        try
        {
            all = root.FindAll(TreeScope.Descendants, Condition.TrueCondition);
        }
        catch
        {
            return found;
        }

        foreach (AutomationElement e in all)
        {
            if (found.Count >= limit) break;
            string name, role;
            System.Windows.Rect r;
            bool enabled, offscreen;
            try
            {
                var c = e.Current;
                name = c.Name;
                role = c.ControlType.ProgrammaticName.Replace("ControlType.", string.Empty);
                r = c.BoundingRectangle;
                enabled = c.IsEnabled;
                offscreen = c.IsOffscreen;
            }
            catch
            {
                continue; // an element that went away mid-walk
            }

            if (string.IsNullOrWhiteSpace(name) || !enabled) continue;
            /* Offscreen is skipped for a list of things to press, and kept
               for REVEAL, whose whole job is to bring one into view. */
            if (offscreen && !includeOffscreen) continue;
            if (!Useful.Contains(role)) continue;
            /* A zero or negative rectangle is a control that is not really
               there - Gmail parks offscreen labels at -12091,-12388. */
            if (r.Width < 2 || r.Height < 2 || double.IsInfinity(r.Width)) continue;

            var invokable = false;
            try { invokable = e.GetSupportedPatterns().Any(p => p.ProgrammaticName.Contains("Invoke")); }
            catch { /* some elements refuse the question */ }

            found.Add(new Found(
                name.Length > 80 ? name[..80] : name,
                role, (int)r.X, (int)r.Y, (int)r.Width, (int)r.Height, invokable));
        }
        return found;
    }

    /// <summary>
    /// Everything usable in the foreground window, as JSON, for the model.
    ///
    /// This is what replaces guessing. The model is handed names and
    /// rectangles and picks one, so a click is a lookup and a miss is a
    /// wrong choice rather than a wrong estimate - which is the difference
    /// between a mistake it can correct and one it repeats.
    /// </summary>
    public static void Elements(string filter, int limit)
    {
        var root = TargetTree();
        if (root is null)
        {
            Console.WriteLine("ELEMENTS FAILED no-window-to-act-on");
            return;
        }

        var found = Collect(root, 4000);
        if (!string.IsNullOrWhiteSpace(filter))
        {
            found = found
                .Where(f => f.Name.Contains(filter, StringComparison.OrdinalIgnoreCase)
                         || f.Role.Contains(filter, StringComparison.OrdinalIgnoreCase))
                .ToList();
        }

        /*
         * BOXES YOU CAN TYPE IN FIRST, then things you press, then text.
         *
         * The list is capped - sixty names is already most of a screenshot's
         * worth of tokens - and Gmail alone reports 971 elements, 673 of them
         * named. So what gets cut matters: under the old order (everything
         * interactive by Y, text last) the compose window's recipient box sat
         * below a whole left-hand navigation bar of buttons and could fall
         * off the end of the list entirely. The box you are about to fill in
         * is the single most useful thing on the list.
         */
        static int Rank(string role) => role switch
        {
            "Edit" or "ComboBox" => 0,
            "Text" or "Document" => 2,
            _ => 1
        };

        /*
         * And one entry per name per role.
         *
         * A mail list reports forty controls called "Select", a dozen called
         * "Unread". Repeats fill the cap with choices that cannot be told
         * apart - PRESS picks by name, so forty identical names are one
         * target, not forty - and they push the controls that are actually
         * distinct off the end.
         */
        var ordered = found
            .GroupBy(f => $"{f.Role}\u0000{f.Name}")
            .Select(g => g.First())
            .OrderBy(f => Rank(f.Role))
            .ThenBy(f => f.Y)
            .ThenBy(f => f.X)
            .Take(limit)
            .ToList();

        var json = JsonSerializer.Serialize(ordered.Select(f => new
        {
            name = f.Name,
            role = f.Role,
            x = f.X + f.W / 2,
            y = f.Y + f.H / 2,
            w = f.W,
            h = f.H
        }));
        /* Which window they came from, because once they came from Wumpy's
           own and nothing in the reply said so. The model is shown this. */
        Console.WriteLine(
            $"ELEMENTS ok count={ordered.Count} total={found.Count} " +
            $"window={Encode(TargetTitle())} {json}");
    }

    /// <summary>
    /// How well a candidate matches what was asked for. Higher is better,
    /// zero is no match at all.
    /// </summary>
    private static int Score(string name, string want)
    {
        if (name.Equals(want, StringComparison.OrdinalIgnoreCase)) return 100;
        if (name.StartsWith(want, StringComparison.OrdinalIgnoreCase)) return 80;
        if (name.Contains(want, StringComparison.OrdinalIgnoreCase)) return 60;
        /* Every word present, in any order: "To recipients" finds
           "To recipients, Press Delete to remove". */
        var words = want.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length > 1 && words.All(w => name.Contains(w, StringComparison.OrdinalIgnoreCase))) return 40;
        return 0;
    }

    /// <summary>
    /// Presses the named control, preferring Invoke so the pointer is left
    /// alone, and reports exactly which element it chose.
    ///
    /// Saying WHICH one matters as much as doing it. "clicked something
    /// called To recipients at 612,300" is correctable; "clicked" is not,
    /// and the complaint that started this was a loop of uncorrectable
    /// clicks.
    /// </summary>
    public static void Press(string want, bool focusOnly, string verb)
    {
        var root = TargetTree();
        if (root is null)
        {
            Console.WriteLine($"{verb} FAILED no-window-to-act-on");
            return;
        }

        /* FOCUS is about to be typed into, so it wants the box rather than
           the label beside it with the same name. */
        var chosen = Best(root, want, includeOffscreen: false, preferEditable: focusOnly);
        if (chosen is null)
        {
            Console.WriteLine($"{verb} FAILED nothing-named {Encode(want)}");
            return;
        }

        var el = FindAgain(root, chosen, out var exact);
        if (el is null)
        {
            Console.WriteLine($"{verb} FAILED element-vanished");
            return;
        }

        var where = $"{chosen.X + chosen.W / 2},{chosen.Y + chosen.H / 2}";
        /* `matched` says whether this is the control that was chosen or just
           another one with the same name, which is the difference between
           pressing a row and pressing a different row. */
        var what = $"name={Encode(chosen.Name)} role={chosen.Role} at={where} " +
                   $"matched={(exact ? "spot" : "name-only")}";

        try
        {
            /*
             * Focus for anything that takes typing, Invoke for anything that
             * is pressed. An Edit that is Invoked does nothing useful, and a
             * Button that is only focused is not clicked - getting these the
             * wrong way round is a silent no-op, which is the failure this
             * whole file exists to stop.
             */
            if (focusOnly || chosen.Role is "Edit" or "ComboBox" or "Document")
            {
                /* A focus that did not take is a FAILED step, not an ok one
                   with a flag on the end. Same rule as the tab below: the
                   step either did the thing or it did not. */
                var took = TakeFocus(el, out var how);
                Console.WriteLine(took
                    ? $"{verb} ok {how} {what} focused=yes"
                    : $"{verb} FAILED did-not-take-keyboard {what} {how} focused=no");
                return;
            }
            if (chosen.Invokable && el.TryGetCurrentPattern(InvokePattern.Pattern, out var pattern))
            {
                ((InvokePattern)pattern).Invoke();
                Console.WriteLine($"{verb} ok via=invoke {what}");
                return;
            }
            /*
             * A BROWSER TAB IS NOT INVOKED, IT IS SELECTED.
             *
             * This is the bug behind "I asked her to go to Gmail... the
             * annoying thing is that it uses tabs. What the hell?". From the
             * log, three times in eighteen seconds:
             *
             *   Press "Inbox - ... - Gmail" -> PRESS ok via=focus-fallback
             *     role=TabItem at=158,20 matched=spot focused=yes
             *   the foreground window is now "Online GA Test for Scholarship
             *     and 9 more pages" (ours, carrying on)
             *
             * The tab never changed. A TabItem supports SelectionItem and not
             * Invoke, so it fell through to the focus fallback, which moves
             * the UIA focus to the tab and does not pick it - and that was
             * reported as ok. The model believed it, pressed "Compose", and
             * got nothing-named, because Compose is in a page that was still
             * behind another tab. Every step after this one was aimed at a
             * screen that had not changed.
             *
             * Select is what a screen reader uses to switch a tab, and it is
             * the same pattern for a list row and a radio button.
             */
            if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out var selection))
            {
                var item = (SelectionItemPattern)selection;
                item.Select();
                /* Selected is a STATE, so unlike a press it can be read back
                   - and a select that did not take must say so rather than
                   send the next step at the old screen. */
                var took = false;
                try { took = item.Current.IsSelected; }
                catch { /* an element that moved under us is not a yes */ }
                Console.WriteLine(took
                    ? $"{verb} ok via=select {what}"
                    : $"{verb} FAILED select-did-not-take {what}");
                return;
            }
            /* A checkbox is toggled, for the same reason: no Invoke on it. */
            if (el.TryGetCurrentPattern(TogglePattern.Pattern, out var toggle))
            {
                var box = (TogglePattern)toggle;
                box.Toggle();
                var state = "unknown";
                try { state = box.Current.ToggleState.ToString(); }
                catch { /* as above */ }
                Console.WriteLine($"{verb} ok via=toggle {what} now={state}");
                return;
            }
            /*
             * Nothing left that presses it, so say that instead of "ok".
             *
             * The fallback used to focus the element and report success,
             * which is the one thing this file exists to prevent: a step
             * that did nothing and said it worked. The role and the point
             * are in the report, so a click is still available to a plan
             * that decides it wants one.
             */
            Console.WriteLine($"{verb} FAILED cannot-press {what} - nothing in it answers a press");
        }
        catch (Exception ex)
        {
            /* Reported rather than swallowed, and with the element named, so
               the next attempt can pick a different one. */
            Console.WriteLine($"{verb} FAILED {ex.GetType().Name} {what}");
        }
    }

    /// <summary>
    /// Puts the keyboard in a control, and says whether it actually went there.
    ///
    /// SetFocus returning without throwing is not evidence. The caller is
    /// about to send characters, and characters go to whatever holds the
    /// keyboard at that instant - so a focus that quietly did not take is
    /// how an email address ends up typed into a web page, where single
    /// letters are shortcuts. That is where the user's three empty compose
    /// windows came from: "it composed three things, didn't put anything
    /// inside the sender."
    ///
    /// So: ask, then check. And ask the right question.
    ///
    /// UI AUTOMATION FOCUS IS NOT THE KEYBOARD. This is the bug behind the
    /// second Gmail attempt, and it is subtler than the first. From the log:
    ///
    ///   FOCUS ok via=focus name="To recipients" role=ComboBox focused=yes
    ///   FILL FAILED the text did not land: "To recipients" says ""
    ///
    /// Both lines are true. SetFocus on a Chromium element sets the DOM focus
    /// and HasKeyboardFocus duly answers yes - in a window that is not in
    /// front. Characters do not follow that. They follow the FOREGROUND
    /// window, which while a plan runs is usually Wumpy's own panel, because
    /// `Target` walks underneath it on purpose. So ctrl+a and ctrl+v went to
    /// the panel, the box stayed empty, and the report said the focus was
    /// fine - three times, with the model dutifully trying again.
    ///
    /// Hence two conditions, not one: the element holds the UIA focus AND its
    /// window is the one in front. The window is raised first, through the
    /// same two-lever routine the panel uses, because a SetFocus into a
    /// background window is also likelier to be refused outright.
    ///
    /// The wrapper case is handled here too: Gmail's recipient box is a
    /// ComboBox around an input, and some wrappers cannot take focus at all
    /// while the editable thing inside them can.
    /// </summary>
    private static bool TakeFocus(AutomationElement el, out string note)
    {
        /* The element came out of TargetTree, so its window is the target. */
        var hwnd = Target();
        var front = Program.RaiseNow(hwnd, 1200);

        var via = "none";
        if (Put(el)) via = "focus";
        else
        {
            var inner = InnerFocusable(el);
            if (inner is not null && Put(inner)) via = "focus-inner";
        }

        note = $"via={via} fg={(front ? "yes" : "no")}";
        return via != "none" && front;
    }

    /// <summary>
    /// SetFocus, then the only question that matters, twice.
    ///
    /// Twice because a web app moves focus in its own handlers: the first
    /// read can catch the moment before the page has settled. 80ms is a
    /// frame or two and is only ever paid on the way to a "no".
    /// </summary>
    private static bool Put(AutomationElement el)
    {
        try { el.SetFocus(); }
        catch { /* an answer of no, below */ }
        if (HasFocus(el)) return true;
        Thread.Sleep(80);
        return HasFocus(el);
    }

    /// <summary>
    /// The editable thing inside a control that will not take focus itself.
    ///
    /// Same shape as Inner, and the same reason: the name and the role belong
    /// to the outer element and the caret belongs to an input inside it.
    /// Bounded for the same reason too - a field is a small subtree, and the
    /// cap is what stops a bad match walking a page.
    /// </summary>
    private static AutomationElement? InnerFocusable(AutomationElement el)
    {
        try
        {
            var inside = el.FindAll(
                TreeScope.Descendants,
                new AndCondition(
                    new PropertyCondition(AutomationElement.IsKeyboardFocusableProperty, true),
                    new OrCondition(
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document))));
            var seen = 0;
            foreach (AutomationElement child in inside)
            {
                if (++seen > 8) break;
                return child;
            }
        }
        catch
        {
            /* A tree that moved under us is not an answer. */
        }
        return null;
    }

    private static bool HasFocus(AutomationElement el)
    {
        try { return el.Current.HasKeyboardFocus; }
        catch { return false; }
    }

    /// <summary>
    /// Reads a named control back, so a plan can check its own work.
    ///
    /// This is the cheap half of "look again between steps". Looking used to
    /// mean a screenshot: about 1,100 tokens of a free tier that runs out,
    /// plus a model deciding what it sees. Reading the To box after typing
    /// into it is a string comparison - and it is the exact question the
    /// failures were about ("it keeps on missing the TO fillin box"), asked
    /// directly instead of inferred from a picture.
    ///
    /// ValuePattern first, because that is what an Edit holds. Then the
    /// text pattern, then the name, because a Document and a Text report
    /// their contents in different places and a plan should not have to know
    /// which kind of control it is looking at.
    /// </summary>
    public static void Value(string want)
    {
        var root = TargetTree();
        if (root is null)
        {
            Console.WriteLine("VALUE FAILED no-window-to-act-on");
            return;
        }

        var best = Best(root, want);
        if (best is null)
        {
            Console.WriteLine($"VALUE FAILED nothing-named {Encode(want)}");
            return;
        }

        var el = FindAgain(root, best, out var exact);
        if (el is null)
        {
            Console.WriteLine("VALUE FAILED element-vanished");
            return;
        }

        var text = string.Empty;
        var via = "none";
        try
        {
            if (el.TryGetCurrentPattern(ValuePattern.Pattern, out var value))
            {
                text = ((ValuePattern)value).Current.Value ?? string.Empty;
                via = "value";
            }
            else if (el.TryGetCurrentPattern(TextPattern.Pattern, out var textPattern))
            {
                text = ((TextPattern)textPattern).DocumentRange.GetText(4000) ?? string.Empty;
                via = "text";
            }
            else
            {
                text = best.Name;
                via = "name";
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"VALUE FAILED {ex.GetType().Name} name={Encode(best.Name)}");
            return;
        }

        /*
         * AN EMPTY ANSWER FROM A WRAPPER IS NOT AN EMPTY BOX.
         *
         * The other half of the Gmail attempt, twice in ten seconds:
         *
         *   FOCUS ok via=focus name="To recipients" role=ComboBox
         *     at=1448,437 matched=spot focused=yes
         *   FILL FAILED the text did not land: "To recipients" says ""
         *     (via value), not "stanley"
         *
         * The focus landed, the paste went in, and then the proof failed:
         * Gmail's recipient field is a ComboBox whose own ValuePattern reads
         * empty however much text is in it, because the characters live in an
         * <input> inside it. So a fill that may well have worked reported
         * that the characters "went somewhere else", and the plan stopped.
         *
         * When the control itself says nothing, look one level in before
         * believing it. Only when it is empty, so a box that answers for
         * itself is read exactly as it was.
         */
        if (text.Length == 0 && best.Role is not "Document")
        {
            var inner = Inner(el, out var innerVia);
            if (inner.Length > 0)
            {
                text = inner;
                via = innerVia;
            }
        }

        /* Trimmed, because a Document can hold the whole page and the caller
           is checking a field, not reading a book. */
        if (text.Length > 600) text = text[..600];
        Console.WriteLine(
            $"VALUE ok via={via} name={Encode(best.Name)} role={best.Role} " +
            $"matched={(exact ? "spot" : "name-only")} " +
            $"len={text.Length} text={Encode(text)}");
    }

    /// <summary>
    /// Who has the keyboard right now, and what is selected in it.
    ///
    /// The one question a coordinate click cannot answer about itself, and
    /// the reason typing after one was banned outright: SendInput posts to
    /// whatever holds the focus at that instant, so a click that missed sends
    /// an email address into a web page as a string of shortcuts.
    ///
    /// Nothing here moves, presses or changes anything. It is a read, taken
    /// straight after a click, and it is what lets `caret` be trusted with
    /// the typing that a bare `click` is not: the focused element names
    /// itself, says whether it is text at all, and hands back its selection -
    /// so "I double-clicked the word thirty's" stops being a hope and
    /// becomes a string the model can check before it types over it.
    /// </summary>
    public static void Focused()
    {
        AutomationElement? el;
        try
        {
            el = AutomationElement.FocusedElement;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"FOCUSED FAILED {ex.GetType().Name}");
            return;
        }
        if (el is null)
        {
            Console.WriteLine("FOCUSED FAILED nothing-has-the-keyboard");
            return;
        }

        string name, role;
        bool ours;
        try
        {
            var c = el.Current;
            name = c.Name ?? string.Empty;
            role = c.ControlType.ProgrammaticName.Replace("ControlType.", string.Empty);
            /* Wumpy's own panel is the normal foreground window while someone
               is typing at it, so "the click did not reach their window" is
               the likeliest single failure and worth naming as itself. */
            ours = Owner != 0 && (uint)c.ProcessId == Owner;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"FOCUSED FAILED {ex.GetType().Name}");
            return;
        }

        /*
         * Whether characters would go INTO it, which is three answers.
         *
         * The text pattern is asked first and a read-only value is only
         * believed without one, because Chromium gives its root Document a
         * ValuePattern holding the page's URL with IsReadOnly set - so a
         * contenteditable asked the other way round reports itself as text
         * that cannot be edited, and the step would refuse every document on
         * the web.
         */
        var takes = "no";
        try
        {
            if (el.TryGetCurrentPattern(TextPattern.Pattern, out _)) takes = "yes";
            else if (el.TryGetCurrentPattern(ValuePattern.Pattern, out var value))
                takes = ((ValuePattern)value).Current.IsReadOnly ? "readonly" : "yes";
            else if (role is "Edit" or "Document") takes = "yes";
        }
        catch
        {
            /* An element that will not answer is not text as far as this is
               concerned, which is the safe way for the answer to be wrong. */
        }

        var selected = string.Empty;
        try
        {
            if (el.TryGetCurrentPattern(TextPattern.Pattern, out var pattern))
            {
                var ranges = ((TextPattern)pattern).GetSelection();
                /* A caret with no selection is a degenerate range, which is
                   an empty string - the same answer as no range at all, and
                   the right one either way. */
                if (ranges is not null && ranges.Length > 0)
                    selected = ranges[0].GetText(200) ?? string.Empty;
            }
        }
        catch
        {
            /* SupportedTextSelection.None throws rather than returning
               nothing. The caller reads an empty selection as "cannot prove
               it", which is exactly what this is. */
        }

        Console.WriteLine(
            $"FOCUSED ok role={role} ours={(ours ? "yes" : "no")} takes={takes} " +
            $"name={Encode(name)} len={selected.Length} selected={Encode(selected)}");
    }

    /// <summary>
    /// The text inside a control whose own value is empty.
    ///
    /// A web field is often a wrapper: the name and the role belong to the
    /// outer element and the characters belong to an Edit inside it. Reading
    /// the outer one gives "" and reading the inner one gives the answer, and
    /// which it is cannot be known from the role - Gmail's recipient box is a
    /// ComboBox either way.
    ///
    /// Bounded on purpose. The caller is checking a field it just typed into,
    /// so the text is at the top of a small subtree; eight is more than any
    /// field holds, and the ceiling is what stops this becoming a walk of a
    /// page with a thousand nodes when the match was something large.
    /// </summary>
    private static string Inner(AutomationElement el, out string via)
    {
        via = "none";
        try
        {
            var inside = el.FindAll(
                TreeScope.Descendants,
                new OrCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document)));
            var seen = 0;
            foreach (AutomationElement child in inside)
            {
                if (++seen > 8) break;
                if (child.TryGetCurrentPattern(ValuePattern.Pattern, out var value))
                {
                    var held = ((ValuePattern)value).Current.Value ?? string.Empty;
                    if (held.Length > 0)
                    {
                        via = "inner-value";
                        return held;
                    }
                }
                if (child.TryGetCurrentPattern(TextPattern.Pattern, out var text))
                {
                    var held = ((TextPattern)text).DocumentRange.GetText(600) ?? string.Empty;
                    if (held.Trim().Length > 0)
                    {
                        via = "inner-text";
                        return held;
                    }
                }
            }
        }
        catch
        {
            /* A tree that moved under us is not an answer. The caller keeps
               the empty read it already had, which is the honest one. */
        }
        return string.Empty;
    }

    /// <summary>
    /// Scrolls a named control into view, without touching the pointer.
    ///
    /// Everything below the fold used to be out of reach: the elements list
    /// only reports what is on screen, so a Send button under the window's
    /// edge simply did not exist as far as a plan was concerned. ScrollItem
    /// is how a screen reader does this, and it asks the container to move
    /// rather than simulating a wheel over it.
    /// </summary>
    public static void Reveal(string want)
    {
        var root = TargetTree();
        if (root is null)
        {
            Console.WriteLine("REVEAL FAILED no-window-to-act-on");
            return;
        }

        /* Offscreen elements are skipped by Collect - that is right for a
           list of things to press and wrong here, since bringing an
           offscreen thing into view is the entire point. */
        var best = Best(root, want, includeOffscreen: true);
        if (best is null)
        {
            Console.WriteLine($"REVEAL FAILED nothing-named {Encode(want)}");
            return;
        }

        var el = FindAgain(root, best);
        if (el is null)
        {
            Console.WriteLine("REVEAL FAILED element-vanished");
            return;
        }

        try
        {
            if (el.TryGetCurrentPattern(ScrollItemPattern.Pattern, out var scroll))
            {
                ((ScrollItemPattern)scroll).ScrollIntoView();
                var r = el.Current.BoundingRectangle;
                Console.WriteLine(
                    $"REVEAL ok name={Encode(best.Name)} role={best.Role} " +
                    $"at={(int)(r.X + r.Width / 2)},{(int)(r.Y + r.Height / 2)}");
                return;
            }
            Console.WriteLine($"REVEAL FAILED no-scroll-pattern name={Encode(best.Name)}");
        }
        catch (Exception ex)
        {
            Console.WriteLine($"REVEAL FAILED {ex.GetType().Name} name={Encode(best.Name)}");
        }
    }

    /// <summary>
    /// The best match for a name, shared by PRESS, VALUE and REVEAL so that
    /// all three choose the same element for the same words.
    /// </summary>
    private static Found? Best(
        AutomationElement root,
        string want,
        bool includeOffscreen = false,
        bool preferEditable = false)
    {
        /*
         * `preferEditable` is for FOCUS and FILL, where the caller is about
         * to type.
         *
         * A web page labels its fields: "To recipients" is the name of the
         * box AND the name of the text sitting beside it, and an exact match
         * on a label beats a partial match on the box - so the keyboard went
         * to a piece of static text, which cannot hold it. The characters
         * then go wherever the keyboard already was, which in Gmail means
         * single letters as shortcuts. Asked to put the cursor somewhere,
         * prefer the thing that takes a cursor.
         */
        var best = Collect(root, 4000, includeOffscreen)
            .Select(f => (f, score: Score(f.Name, want)))
            .Where(t => t.score > 0)
            .OrderByDescending(t => preferEditable && t.f.Role is "Edit" or "ComboBox" or "Document"
                ? t.score + 25
                : t.score)
            .ThenBy(t => t.f.Role is "Text" or "Document" ? 1 : 0)
            .ThenBy(t => t.f.Y)
            .FirstOrDefault();
        return best.f;
    }

    /// <summary>
    /// Re-finds the element, because Collect's record is a snapshot.
    ///
    /// Matching on name AND position: a page can hold several controls with
    /// the same name, and the one that was chosen is the one at that spot.
    /// </summary>
    private static AutomationElement? FindAgain(AutomationElement root, Found f) =>
        FindAgain(root, f, out _);

    /// <summary>
    /// The same, saying whether it is really the element that was chosen.
    ///
    /// The old fallback was `all[0]`: if nothing sat at the remembered spot it
    /// took the first control with that name and said nothing. That is a
    /// different control - possibly a different message, a different row, a
    /// different compose window - and it was reported as success. Worse for
    /// VALUE than for PRESS: `fill` proves itself by reading the box back, and
    /// reading a DIFFERENT box with the same name proves nothing at all.
    ///
    /// So: the nearest one, and the caller is told when it was not exact.
    /// </summary>
    private static AutomationElement? FindAgain(AutomationElement root, Found f, out bool exact)
    {
        exact = false;
        try
        {
            var byName = new PropertyCondition(AutomationElement.NameProperty, f.Name);
            var all = root.FindAll(TreeScope.Descendants, byName);
            AutomationElement? nearest = null;
            var bestGap = double.MaxValue;
            foreach (AutomationElement e in all)
            {
                try
                {
                    var r = e.Current.BoundingRectangle;
                    var gap = Math.Abs(r.X - f.X) + Math.Abs(r.Y - f.Y);
                    if ((int)r.X == f.X && (int)r.Y == f.Y)
                    {
                        exact = true;
                        return e;
                    }
                    if (gap < bestGap)
                    {
                        bestGap = gap;
                        nearest = e;
                    }
                }
                catch { /* gone */ }
            }
            /* A couple of pixels is the same control after a redraw; a hundred
               is a different one wearing the same name. */
            exact = nearest is not null && bestGap <= 4;
            return nearest ?? (all.Count > 0 ? all[0] : null);
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Quoted, so a name with a space survives a line protocol.</summary>
    private static string Encode(string s) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(s));
}
