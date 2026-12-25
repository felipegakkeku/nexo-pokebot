using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Nexo PokeBot")]
[assembly: AssemblyDescription("Nexo PokeBot: Hub multi-contas e automacao desenvolvidos especificamente para o PokeIdle")]
[assembly: AssemblyProduct("Nexo PokeBot")]
[assembly: AssemblyCompany("Nexo")]
[assembly: AssemblyCopyright("Copyright (c) 2026 Felipe (gake) / Nexo PokeBot (AGPL-3.0)")]

namespace PokeBotDesktop
{
    internal static class Theme
    {
        public static readonly Color BgWindow = Color.FromArgb(10, 15, 25);
        public static readonly Color BgCard = Color.FromArgb(20, 28, 43);
        public static readonly Color BgTile = Color.FromArgb(14, 21, 34);
        public static readonly Color BgInput = Color.FromArgb(12, 19, 32);
        public static readonly Color BgHover = Color.FromArgb(26, 38, 60);
        public static readonly Color BorderSubtle = Color.FromArgb(30, 41, 59);
        public static readonly Color BorderInput = Color.FromArgb(45, 59, 85);

        public static readonly Color TextPrimary = Color.FromArgb(241, 245, 249);
        public static readonly Color TextMuted = Color.FromArgb(148, 163, 184);
        public static readonly Color TextDim = Color.FromArgb(135, 151, 174);

        public static readonly Color Blue = Color.FromArgb(37, 99, 235);
        public static readonly Color BlueLight = Color.FromArgb(96, 165, 250);
        public static readonly Color Green = Color.FromArgb(16, 185, 129);
        public static readonly Color GreenBright = Color.FromArgb(74, 222, 128);
        public static readonly Color Teal = Color.FromArgb(13, 148, 136);
        public static readonly Color Amber = Color.FromArgb(245, 158, 11);
        public static readonly Color Red = Color.FromArgb(239, 68, 68);
        public static readonly Color Purple = Color.FromArgb(124, 58, 237);

        public static GraphicsPath RoundedRect(Rectangle r, int radius)
        {
            var path = new GraphicsPath();
            int d = Math.Max(2, radius * 2);
            if (d > r.Width) d = r.Width;
            if (d > r.Height) d = r.Height;
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static Color AdjustBrightness(Color c, int delta)
        {
            int r = Math.Max(0, Math.Min(255, c.R + delta));
            int g = Math.Max(0, Math.Min(255, c.G + delta));
            int b = Math.Max(0, Math.Min(255, c.B + delta));
            return Color.FromArgb(c.A, r, g, b);
        }
    }

    internal sealed class RoundedCard : Panel
    {
        public string CardTitle { get; set; }
        public int CornerRadius { get; set; }
        public Color FillColor { get; set; }
        public Color BorderColor { get; set; }

        public RoundedCard()
        {
            CornerRadius = 13;
            FillColor = Theme.BgCard;
            BorderColor = Theme.BorderSubtle;
            BackColor = Theme.BgWindow;
            DoubleBuffered = true;
            ResizeRedraw = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var bgBrush = new SolidBrush(Theme.BgWindow))
            {
                g.FillRectangle(bgBrush, ClientRectangle);
            }

            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, CornerRadius))
            using (var fill = new SolidBrush(FillColor))
            using (var pen = new Pen(BorderColor, 1f))
            {
                g.FillPath(fill, path);
                g.DrawPath(pen, path);
            }

            if (!string.IsNullOrEmpty(CardTitle))
            {
                using (var font = new Font("Segoe UI", 10f, FontStyle.Bold))
                {
                    TextRenderer.DrawText(
                        g,
                        CardTitle,
                        font,
                        new Rectangle(16, 12, Math.Max(40, Width - 32), 22),
                        Theme.TextPrimary,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis
                    );
                }
            }
        }
    }

    internal sealed class PillButton : Control
    {
        private bool _hover;
        private bool _pressed;
        private Color _bgColor = Theme.BgTile;
        private Color _borderColor = Theme.BorderInput;
        private int _radius = 7;

        public Color BgColor
        {
            get { return _bgColor; }
            set { _bgColor = value; Invalidate(); }
        }

        public Color BorderColor
        {
            get { return _borderColor; }
            set { _borderColor = value; Invalidate(); }
        }

        public int CornerRadius
        {
            get { return _radius; }
            set { _radius = value; Invalidate(); }
        }

        public PillButton()
        {
            DoubleBuffered = true;
            Cursor = Cursors.Hand;
            AccessibleRole = AccessibleRole.PushButton;
            ForeColor = Theme.TextPrimary;
            Font = new Font("Segoe UI", 8.6f, FontStyle.Bold);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
        }

        protected override void OnTextChanged(EventArgs e)
        {
            base.OnTextChanged(e);
            Invalidate();
        }

        protected override void OnEnabledChanged(EventArgs e)
        {
            base.OnEnabledChanged(e);
            Invalidate();
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; _pressed = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { _pressed = true; Invalidate(); } base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { _pressed = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override bool IsInputKey(Keys keyData)
        {
            return keyData == Keys.Enter || base.IsInputKey(keyData);
        }
        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter) e.Handled = true;
            base.OnKeyDown(e);
        }
        protected override void OnKeyUp(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter)
            {
                e.Handled = true;
                OnClick(EventArgs.Empty);
            }
            base.OnKeyUp(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;

            Color fill = !Enabled
                ? Theme.BgTile
                : (_pressed ? Theme.AdjustBrightness(_bgColor, -14) : (_hover ? Theme.AdjustBrightness(_bgColor, 16) : _bgColor));
            Color border = !Enabled ? Theme.BorderSubtle : (Focused ? Theme.TextPrimary : (_hover ? Theme.AdjustBrightness(_borderColor, 26) : _borderColor));
            Color txt = !Enabled ? Theme.TextDim : ForeColor;

            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, _radius))
            using (var br = new SolidBrush(fill))
            using (var pen = new Pen(border, 1f))
            {
                g.FillPath(br, path);
                g.DrawPath(pen, path);
            }

            int hPad = Width <= 30 ? 0 : 6;
            TextFormatFlags flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix;
            if (Width > 30) flags |= TextFormatFlags.EndEllipsis;
            TextRenderer.DrawText(
                g,
                Text ?? "",
                Font,
                new Rectangle(hPad, 0, Math.Max(4, Width - hPad * 2), Height),
                txt,
                flags
            );
        }
    }

    internal sealed class StatusPill : Control
    {
        private Color _dotColor = Theme.Amber;
        private Color _pillBg = Color.FromArgb(30, 41, 59);

        public StatusPill()
        {
            DoubleBuffered = true;
            Font = new Font("Segoe UI", 8f, FontStyle.Bold);
            ForeColor = Theme.Amber;
            Text = "INICIANDO";
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
        }

        public void SetStatus(string label, Color accent, Color bgTint)
        {
            Text = label;
            _dotColor = accent;
            ForeColor = accent;
            _pillBg = bgTint;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, Height / 2))
            using (var br = new SolidBrush(_pillBg))
            using (var pen = new Pen(Color.FromArgb(90, _dotColor), 1f))
            {
                g.FillPath(br, path);
                g.DrawPath(pen, path);
            }

            int dotSize = 7;
            using (var dotBr = new SolidBrush(_dotColor))
            {
                g.FillEllipse(dotBr, 9, (Height - dotSize) / 2, dotSize, dotSize);
            }

            TextRenderer.DrawText(
                g,
                Text ?? "",
                Font,
                new Rectangle(19, 0, Math.Max(10, Width - 24), Height),
                ForeColor,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis
            );
        }
    }

    internal sealed class DarkToggleSwitch : Control
    {
        private bool _checked;
        private bool _hover;
        private Color _onColor = Theme.Green;

        public event EventHandler CheckedChanged;

        public bool Checked
        {
            get { return _checked; }
            set
            {
                if (_checked == value) return;
                _checked = value;
                Invalidate();
                EventHandler h = CheckedChanged;
                if (h != null) h(this, EventArgs.Empty);
            }
        }

        public Color OnColor
        {
            get { return _onColor; }
            set { _onColor = value; Invalidate(); }
        }

        public void SetCheckedQuiet(bool val)
        {
            if (_checked != val)
            {
                _checked = val;
                Invalidate();
            }
        }

        public DarkToggleSwitch()
        {
            DoubleBuffered = true;
            Cursor = Cursors.Hand;
            AccessibleRole = AccessibleRole.CheckButton;
            Font = new Font("Segoe UI", 9f);
            ForeColor = Theme.TextPrimary;
            Height = 24;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnClick(EventArgs e) { Checked = !Checked; base.OnClick(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnKeyUp(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Space)
            {
                e.Handled = true;
                OnClick(EventArgs.Empty);
            }
            base.OnKeyUp(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;

            int trackW = 32;
            int trackH = 17;
            int trackY = (Height - trackH) / 2;
            Rectangle track = new Rectangle(1, trackY, trackW, trackH);

            Color trackColor = _checked
                ? (_hover ? Theme.AdjustBrightness(_onColor, 14) : _onColor)
                : (_hover ? Color.FromArgb(51, 65, 85) : Color.FromArgb(37, 48, 68));

            using (GraphicsPath p = Theme.RoundedRect(track, trackH / 2))
            using (var br = new SolidBrush(trackColor))
            {
                g.FillPath(br, p);
            }

            int knobSize = 13;
            int knobX = _checked ? (track.Right - knobSize - 2) : (track.X + 2);
            int knobY = trackY + 2;
            using (var knobBr = new SolidBrush(_checked ? Color.White : Color.FromArgb(203, 213, 225)))
            {
                g.FillEllipse(knobBr, knobX, knobY, knobSize, knobSize);
            }

            TextRenderer.DrawText(
                g,
                Text ?? "",
                Font,
                new Rectangle(trackW + 9, 0, Math.Max(10, Width - trackW - 10), Height),
                _checked ? Theme.TextPrimary : Theme.TextMuted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis
            );
            if (Focused) ControlPaint.DrawFocusRectangle(g, ClientRectangle);
        }
    }

    internal sealed class DarkComboBox : ComboBox
    {
        private const int WM_PAINT = 0x000F;
        private bool _hover;

        public string Placeholder { get; set; }

        public DarkComboBox()
        {
            DropDownStyle = ComboBoxStyle.DropDownList;
            DrawMode = DrawMode.OwnerDrawFixed;
            FlatStyle = FlatStyle.Flat;
            BackColor = Theme.BgInput;
            ForeColor = Theme.TextPrimary;
            Font = new Font("Segoe UI", 8.8f);
            ItemHeight = 20;
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnDrawItem(DrawItemEventArgs e)
        {
            if (e.Index < 0 || e.Index >= Items.Count) return;
            bool selected = (e.State & DrawItemState.Selected) == DrawItemState.Selected;
            Color bg = selected ? Theme.Blue : Theme.BgInput;
            Color fg = selected ? Color.White : Theme.TextPrimary;

            using (var br = new SolidBrush(bg))
            {
                e.Graphics.FillRectangle(br, e.Bounds);
            }
            string txt = GetItemText(Items[e.Index]);
            TextRenderer.DrawText(
                e.Graphics,
                txt,
                Font,
                new Rectangle(e.Bounds.X + 6, e.Bounds.Y, Math.Max(10, e.Bounds.Width - 10), e.Bounds.Height),
                fg,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis
            );
        }

        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == WM_PAINT)
            {
                using (Graphics g = Graphics.FromHwnd(Handle))
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
                    using (var bg = new SolidBrush(Theme.BgInput))
                    {
                        g.FillRectangle(bg, ClientRectangle);
                    }
                    using (GraphicsPath path = Theme.RoundedRect(r, 6))
                    using (var fill = new SolidBrush(Theme.BgInput))
                    using (var pen = new Pen(Focused || DroppedDown ? Theme.Blue : (_hover ? Color.FromArgb(71, 85, 105) : Theme.BorderInput), 1f))
                    {
                        g.FillPath(fill, path);
                        g.DrawPath(pen, path);
                    }

                    string txt = SelectedItem != null ? GetItemText(SelectedItem) : Placeholder ?? "";
                    TextRenderer.DrawText(
                        g,
                        txt,
                        Font,
                        new Rectangle(8, 0, Math.Max(10, Width - 28), Height),
                        SelectedItem != null ? Theme.TextPrimary : Theme.TextMuted,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis
                    );

                    int cx = Width - 14;
                    int cy = Height / 2 - 2;
                    using (var pen = new Pen(Theme.TextMuted, 1.6f))
                    {
                        g.DrawLine(pen, cx - 4, cy, cx, cy + 4);
                        g.DrawLine(pen, cx, cy + 4, cx + 4, cy);
                    }
                }
            }
        }
    }

    internal sealed class DarkStepper : Control
    {
        private readonly TextBox _input;
        private readonly PillButton _btnDec;
        private readonly PillButton _btnInc;
        private long _min;
        private long _max = 100;
        private long _step = 1;
        private long _value;
        private bool _updating;

        public event EventHandler ValueChanged;

        public long Minimum { get { return _min; } set { _min = value; SetValueQuiet(_value); } }
        public long Maximum { get { return _max; } set { _max = value; SetValueQuiet(_value); } }
        public long Increment { get { return _step; } set { _step = Math.Max(1, value); } }

        public long Value
        {
            get { return _value; }
            set
            {
                long clamped = Math.Max(_min, Math.Min(_max, value));
                bool changed = clamped != _value;
                _value = clamped;
                SyncText();
                if (changed && !_updating)
                {
                    EventHandler h = ValueChanged;
                    if (h != null) h(this, EventArgs.Empty);
                }
            }
        }

        public void SetValueQuiet(long val)
        {
            _updating = true;
            _value = Math.Max(_min, Math.Min(_max, val));
            SyncText();
            _updating = false;
        }

        public DarkStepper()
        {
            DoubleBuffered = true;
            BackColor = Theme.BgCard;
            Height = 26;

            _btnDec = new PillButton
            {
                Text = "-",
                BgColor = Theme.BgTile,
                BorderColor = Theme.BorderSubtle,
                CornerRadius = 5,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
            };
            _btnInc = new PillButton
            {
                Text = "+",
                BgColor = Theme.BgTile,
                BorderColor = Theme.BorderSubtle,
                CornerRadius = 5,
                Font = new Font("Segoe UI", 9f, FontStyle.Bold),
            };
            _input = new TextBox
            {
                BorderStyle = BorderStyle.None,
                BackColor = Theme.BgInput,
                ForeColor = Theme.TextPrimary,
                TextAlign = HorizontalAlignment.Center,
                Font = new Font("Segoe UI", 8.8f, FontStyle.Bold),
            };

            _btnDec.Click += (s, e) => { Value = _value - _step; };
            _btnInc.Click += (s, e) => { Value = _value + _step; };
            _input.Leave += (s, e) => CommitInput();
            _input.KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.Enter)
                {
                    CommitInput();
                    e.SuppressKeyPress = true;
                }
            };

            Controls.Add(_btnDec);
            Controls.Add(_input);
            Controls.Add(_btnInc);
            Resize += (s, e) => LayoutParts();
            LayoutParts();
        }

        private void CommitInput()
        {
            long parsed;
            if (long.TryParse((_input.Text ?? "").Replace(".", "").Replace(",", "").Trim(), out parsed))
            {
                Value = parsed;
            }
            else
            {
                SyncText();
            }
        }

        private void SyncText()
        {
            string s = _value.ToString();
            if (_input.Text != s) _input.Text = s;
        }

        private void LayoutParts()
        {
            int btnW = 22;
            int innerH = Math.Max(18, Height - 4);
            _btnDec.Bounds = new Rectangle(2, 2, btnW, innerH);
            _btnInc.Bounds = new Rectangle(Math.Max(btnW + 4, Width - btnW - 2), 2, btnW, innerH);
            int txtW = Math.Max(20, Width - (btnW * 2) - 8);
            _input.Bounds = new Rectangle(btnW + 4, (Height - 16) / 2 + 1, txtW, 16);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, 6))
            using (var br = new SolidBrush(Theme.BgInput))
            using (var pen = new Pen(Theme.BorderInput, 1f))
            {
                g.FillPath(br, path);
                g.DrawPath(pen, path);
            }
        }
    }

    internal sealed class HpBarControl : Control
    {
        private int _percent;
        private string _labelText = "0 / 0 HP";

        public HpBarControl()
        {
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        public void SetHp(int percent, string label)
        {
            _percent = Math.Max(0, Math.Min(100, percent));
            _labelText = label ?? "";
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath track = Theme.RoundedRect(rect, 7))
            using (var bg = new SolidBrush(Theme.BgTile))
            using (var border = new Pen(Theme.BorderSubtle, 1f))
            {
                g.FillPath(bg, track);
                g.DrawPath(border, track);
            }

            int fillW = (int)Math.Round((Width - 4) * (_percent / 100.0));
            if (fillW > 4)
            {
                Color c1 = _percent > 55 ? Color.FromArgb(16, 185, 129) : (_percent > 25 ? Color.FromArgb(245, 158, 11) : Color.FromArgb(239, 68, 68));
                Color c2 = _percent > 55 ? Color.FromArgb(5, 150, 105) : (_percent > 25 ? Color.FromArgb(217, 119, 6) : Color.FromArgb(185, 28, 28));
                Rectangle fillRect = new Rectangle(2, 2, fillW, Height - 4);
                using (GraphicsPath fp = Theme.RoundedRect(fillRect, 5))
                using (var br = new LinearGradientBrush(fillRect, c1, c2, 90f))
                {
                    g.FillPath(br, fp);
                }
            }

            using (var font = new Font("Segoe UI", 8.2f, FontStyle.Bold))
            {
                TextRenderer.DrawText(
                    g,
                    _labelText,
                    font,
                    ClientRectangle,
                    Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix
                );
            }
        }
    }

    internal sealed class KpiTile : Panel
    {
        public Color AccentColor { get; set; }
        public Label LblTitle { get; private set; }
        public Label LblValue { get; private set; }
        public Label LblSub { get; private set; }

        public KpiTile(string title, Color accent)
        {
            AccentColor = accent;
            DoubleBuffered = true;
            ResizeRedraw = true;
            BackColor = Theme.BgCard;

            LblTitle = new Label
            {
                Text = title.ToUpperInvariant(),
                Location = new Point(10, 9),
                Size = new Size(160, 14),
                ForeColor = Theme.TextDim,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 7.3f, FontStyle.Bold),
                UseMnemonic = false,
            };
            LblValue = new Label
            {
                Text = "0",
                Location = new Point(10, 25),
                Size = new Size(160, 26),
                ForeColor = Theme.TextPrimary,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 14.5f, FontStyle.Bold),
                UseMnemonic = false,
            };
            LblSub = new Label
            {
                Text = "-",
                Location = new Point(10, 52),
                Size = new Size(160, 16),
                ForeColor = Theme.TextMuted,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 7.8f),
                UseMnemonic = false,
            };

            Controls.Add(LblTitle);
            Controls.Add(LblValue);
            Controls.Add(LblSub);
            Resize += (s, e) =>
            {
                int w = Math.Max(40, Width - 18);
                LblTitle.Width = w;
                LblValue.Width = w;
                LblSub.Width = w;
            };
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, 8))
            using (var fill = new SolidBrush(Theme.BgTile))
            using (var pen = new Pen(Theme.BorderSubtle, 1f))
            {
                g.FillPath(fill, path);
                g.DrawPath(pen, path);
            }

            Rectangle accentBar = new Rectangle(10, 1, Math.Max(20, Width - 20), 2);
            using (var br = new SolidBrush(AccentColor))
            {
                g.FillRectangle(br, accentBar);
            }
        }
    }

    internal sealed class SpriteFrame : Panel
    {
        private Image _sprite;

        public SpriteFrame()
        {
            DoubleBuffered = true;
            ResizeRedraw = true;
            BackColor = Theme.BgCard;
        }

        public void SetSprite(Image img)
        {
            _sprite = img;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath path = Theme.RoundedRect(rect, 9))
            using (var br = new SolidBrush(Theme.BgTile))
            using (var pen = new Pen(Theme.BorderInput, 1f))
            {
                g.FillPath(br, path);
                g.DrawPath(pen, path);
            }

            if (_sprite != null)
            {
                int pad = 4;
                g.DrawImage(_sprite, new Rectangle(pad, pad, Width - pad * 2, Height - pad * 2));
            }
            else
            {
                int r = Math.Min(Width, Height) - 20;
                int x = (Width - r) / 2;
                int y = (Height - r) / 2;
                using (var red = new SolidBrush(Color.FromArgb(220, 38, 38)))
                using (var white = new SolidBrush(Color.FromArgb(226, 232, 240)))
                using (var dark = new SolidBrush(Theme.BgTile))
                {
                    g.FillPie(red, x, y, r, r, 180, 180);
                    g.FillPie(white, x, y, r, r, 0, 180);
                    g.FillRectangle(dark, x, y + r / 2 - 2, r, 4);
                    g.FillEllipse(dark, x + r / 2 - 6, y + r / 2 - 6, 12, 12);
                    g.FillEllipse(white, x + r / 2 - 3, y + r / 2 - 3, 6, 6);
                }
            }
        }
    }

    internal sealed class HuntItem
    {
        public string Slug { get; set; }
        public string Label { get; set; }
        public override string ToString() { return Label ?? Slug ?? ""; }
    }

    internal sealed class ProfileItem
    {
        public string Id { get; set; }
        public string Label { get; set; }
        public override string ToString() { return Label ?? Id ?? ""; }
    }

    public sealed class PokeBotMainForm : Form
    {
        private readonly int _account;
        private int ServerPort { get { return 17889 + _account; } }
        private string BaseUrl { get { return "http://127.0.0.1:" + ServerPort; } }

        // Token desta execução: vai para o Node por variável de ambiente e volta em cada chamada à API local.
        private readonly string _apiToken = NewApiToken();
        private static string NewApiToken()
        {
            byte[] bytes = new byte[32];
            using (var rng = new System.Security.Cryptography.RNGCryptoServiceProvider()) { rng.GetBytes(bytes); }
            var sb = new StringBuilder(64);
            foreach (byte b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }

        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly object _pollLock = new object();
        private readonly Dictionary<string, Image> _spriteCache = new Dictionary<string, Image>();

        private System.Threading.Timer _pollTimer;
        private Process _nodeProcess;
        private bool _ownsNodeProcess;
        private bool _isClosing;
        private bool _configDirty;
        private string _backendError;
        private int _lastLogId;
        private string _lastHuntSignature = "";
        private string _lastHuntGuideAlert = "";
        private string _lastSpriteKey = "";
        private string _projectRoot;
        private NotifyIcon _trayIcon;

        // Containers
        private RoundedCard _headerCard;
        private RoundedCard _pokeCard;
        private RoundedCard _metricsCard;
        private RoundedCard _invCard;
        private RoundedCard _cfgCard;
        private RoundedCard _logCard;

        // Header controls
        private Label _lblTitle;
        private StatusPill _statusPill;
        private Label _lblTrainerLine;
        private PillButton _btnStart;
        private PillButton _btnPause;
        private PillButton _btnToggleGame;
        private PillButton _btnLinkedGame;
        private PillButton _btnWeb;
        private PillButton _btnTray;

        private enum Page { Overview, Automation, Connections, Activity }
        private Page _page;
        private Panel _workspace;
        private Panel _pageContent;
        private Panel[] _pages;
        private readonly List<PillButton> _navigation = new List<PillButton>();
        private Label _pageTitle;
        private Label _pageDescription;
        private RoundedCard _quickCard;
        private RoundedCard _connectionCard;
        private RoundedCard _settingsCard;
        private Label _configHint;
        private Label _pokeLoginState;
        private Label _twitchLoginState;
        private Label _kickLoginState;
        private bool _loadingConfig;
        private bool _savingConfig;

        // Active Pokemon & Hunt
        private SpriteFrame _spriteFrame;
        private Label _lblActivePoke;
        private HpBarControl _hpBar;
        private Label _lblHuntInfo;
        private DarkComboBox _cmbHunts;
        private PillButton _btnChangeHunt;

        // KPIs
        private KpiTile _kpiKills;
        private KpiTile _kpiXp;
        private KpiTile _kpiGold;
        private KpiTile _kpiCaps;

        // Inventory & Lives
        private readonly List<Panel> _invChips = new List<Panel>();
        private Label _invPoke;
        private Label _invGreat;
        private Label _invSuper;
        private Label _invUltra;
        private Label _invBeast;
        private Label _invPotion;
        private Label _invRevive;
        private Panel _livesBox;
        private Label _lblLivesHead;
        private Label _lblLivesTw;
        private Label _lblLivesKk;

        // Config controls
        private DarkToggleSwitch _chkCaidos;
        private DarkToggleSwitch _chkEconomy;
        private DarkToggleSwitch _chkEconomyPingOnly;
        private DarkToggleSwitch _chkStandby;
        private DarkToggleSwitch _chkRestock;
        private DarkToggleSwitch _chkPass;
        private DarkToggleSwitch _chkPrey;
        private DarkToggleSwitch _chkNativeHeal;
        private DarkToggleSwitch _chkLives;

        private Label _lblBallNormal;
        private Label _lblBallShiny;
        private Label _lblTargetBalls;
        private Label _lblTargetPotions;
        private Label _lblTargetRevives;
        private Label _lblReserveGold;
        private Label _lblLiveReward;
        private Label _lblLiveTwSlots;
        private Label _lblLiveKkSlots;
        private Label _lblGuideMode;
        private Label _lblGuideMetric;

        private DarkComboBox _cmbBallNormal;
        private DarkComboBox _cmbBallShiny;
        private DarkComboBox _cmbLiveReward;
        private DarkComboBox _cmbGuideMode;
        private DarkComboBox _cmbGuideMetric;
        private static readonly string[] GuideModes = { "off", "notify", "auto" };
        private static readonly string[] GuideMetrics = { "xp", "ouro", "shiny", "otimizado" };
        private DarkStepper _numTargetBalls;
        private DarkStepper _numTargetPotions;
        private DarkStepper _numTargetRevives;
        private DarkStepper _numReserveGold;
        private DarkStepper _numLiveTwitchSlots;
        private DarkStepper _numLiveKickSlots;

        private PillButton _btnLoginTwitch;
        private PillButton _btnLoginKick;
        private PillButton _btnLoginPokeIdle;
        private PillButton _btnRestockNow;
        private PillButton _btnPassNow;
        private PillButton _btnPreyNow;
        private PillButton _btnLivesNow;
        private PillButton _btnSaveCfg;

        // Logs & Game toolbar
        private Label _lblBrowserProfile;
        private DarkComboBox _cmbBrowserProfile;
        private PillButton _btnImportLiveTokens;
        private PillButton _btnImportSession;
        private PillButton _btnReloadSess;
        private string _lastProfileSignature = "";
        private bool _loadingProfile;
        private string _currentLoginInProgress = "";
        private Panel _logWrapper;
        private RichTextBox _rtbLogs;


        // Win32 Interop
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
        [DllImport("user32.dll", CharSet = CharSet.Auto)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll", CharSet = CharSet.Auto)] private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19;
        private const int DWMWA_CAPTION_COLOR = 35;

        public PokeBotMainForm(int account)
        {
            _account = account;
            Text = "Nexo PokeBot v1.0 - Conta " + account;
            Size = new Size(1140, 790);
            MinimumSize = new Size(920, 680);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.BgWindow;
            ForeColor = Theme.TextPrimary;
            Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            DoubleBuffered = true;

            _projectRoot = FindProjectRoot();
            LoadAppIcon();
            BuildUi();

            HandleCreated += (s, e) => EnableDarkTitleBar();
            Resize += (s, e) =>
            {
                if (WindowState != FormWindowState.Minimized)
                {
                    LayoutContent();
                }
            };
            Shown += (s, e) =>
            {
                EnableDarkTitleBar();
                LayoutContent();
                SetupTrayIcon();
                StartBackendAndPolling();
            };
            FormClosing += OnMainFormClosing;
        }

        private void EnableDarkTitleBar()
        {
            try
            {
                int useDark = 1;
                if (DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, 4) != 0)
                {
                    DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref useDark, 4);
                }
                int captionBgr = 0x001A0E09; // #090E1A
                DwmSetWindowAttribute(Handle, DWMWA_CAPTION_COLOR, ref captionBgr, 4);
            }
            catch { }
        }

        private void LoadAppIcon()
        {
            try
            {
                Icon exeIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (exeIcon != null) { Icon = exeIcon; return; }
            }
            catch { }

            if (!string.IsNullOrEmpty(_projectRoot))
            {
                string[] iconCandidates = new[]
                {
                    Path.Combine(_projectRoot, "assets", "nexo-pokebot.ico"),
                    Path.Combine(_projectRoot, "dist", "nexo-pokebot.ico"),
                    Path.Combine(_projectRoot, "dist", "pokebot.ico"),
                };
                foreach (string ico in iconCandidates)
                {
                    if (File.Exists(ico))
                    {
                        try { Icon = new Icon(ico); break; }
                        catch { }
                    }
                }
            }
        }

        private static Label MakeFieldLabel(string text, Control parent)
        {
            var lbl = new Label
            {
                Text = text,
                ForeColor = Theme.TextMuted,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 7.8f, FontStyle.Bold),
                UseMnemonic = false,
            };
            parent.Controls.Add(lbl);
            return lbl;
        }

        private Label AddInvChip(Control parent, string name)
        {
            var chip = new Panel { BackColor = Theme.BgTile };
            var lblName = new Label
            {
                Text = name,
                Location = new Point(9, 5),
                Size = new Size(110, 17),
                ForeColor = Theme.TextMuted,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8.2f),
                UseMnemonic = false,
            };
            var lblVal = new Label
            {
                Text = "0",
                ForeColor = Theme.TextPrimary,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8.8f, FontStyle.Bold),
                TextAlign = ContentAlignment.MiddleRight,
                UseMnemonic = false,
            };
            chip.Controls.Add(lblName);
            chip.Controls.Add(lblVal);
            chip.Resize += (s, e) =>
            {
                lblName.Width = Math.Max(40, chip.Width - 78);
                lblVal.Bounds = new Rectangle(Math.Max(50, chip.Width - 72), 4, 64, 19);
            };
            parent.Controls.Add(chip);
            _invChips.Add(chip);
            return lblVal;
        }

        private void BuildUi()
        {
            _headerCard = new RoundedCard { BorderColor = Theme.BorderInput };
            _lblTitle = new Label
            {
                Text = "PokeBot",
                Font = new Font("Segoe UI", 18f, FontStyle.Bold),
                ForeColor = Theme.TextPrimary,
                BackColor = Color.Transparent,
                UseMnemonic = false,
            };
            _statusPill = new StatusPill();
            _lblTrainerLine = new Label
            {
                Text = "Conta " + _account + "  ·  Conectando ao servidor local…",
                ForeColor = Theme.TextMuted,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 9f),
                AutoEllipsis = true,
                UseMnemonic = false,
            };

            _btnStart = new PillButton { Text = "Iniciar bot", BgColor = Theme.Blue, BorderColor = Theme.BlueLight };
            _btnPause = new PillButton { Text = "Pausar bot" };
            _btnToggleGame = new PillButton { Text = "Abrir jogo" };
            _btnLinkedGame = new PillButton { Text = "Jogar com o bot", BgColor = Theme.Blue, BorderColor = Theme.BlueLight };
            _btnWeb = new PillButton { Text = "Painel web" };
            _btnTray = new PillButton { Text = "Minimizar para bandeja" };

            _btnStart.Click += (s, e) => SendActionAsync("start");
            _btnPause.Click += (s, e) => SendActionAsync("pause");
            _btnToggleGame.Click += (s, e) => SendActionAsync("open-game");
            _btnLinkedGame.Click += (s, e) => SendActionAsync("play-with-bot");
            _btnWeb.Click += (s, e) => OpenWebPanel();
            _btnTray.Click += (s, e) => MinimizeToTray();

            _headerCard.Controls.AddRange(new Control[]
            {
                _lblTitle, _statusPill, _lblTrainerLine, _btnStart, _btnPause, _btnToggleGame, _btnLinkedGame
            });
            Controls.Add(_headerCard);

            string[] pageNames = { "Visão geral", "Automação", "Conexões", "Atividade" };
            for (int i = 0; i < pageNames.Length; i++)
            {
                Page page = (Page)i;
                var button = new PillButton { Text = pageNames[i], Font = new Font("Segoe UI", 10f, FontStyle.Bold) };
                button.Click += (s, e) => ShowPage(page);
                _navigation.Add(button);
                Controls.Add(button);
            }
            Controls.AddRange(new Control[] { _btnWeb, _btnTray });

            _pageTitle = MakeFieldLabel("", this);
            _pageTitle.Font = new Font("Segoe UI", 20f, FontStyle.Bold);
            _pageTitle.ForeColor = Theme.TextPrimary;
            _pageDescription = MakeFieldLabel("", this);
            _pageDescription.Font = new Font("Segoe UI", 9f);

            _workspace = new Panel { AutoScroll = true };
            _pageContent = new Panel();
            _pages = new Panel[pageNames.Length];
            for (int i = 0; i < _pages.Length; i++)
            {
                _pages[i] = new Panel { Dock = DockStyle.Fill, Visible = false };
                _pageContent.Controls.Add(_pages[i]);
            }
            _workspace.Controls.Add(_pageContent);
            Controls.Add(_workspace);

            _pokeCard = new RoundedCard { CardTitle = "Pokémon ativo e hunt" };
            _spriteFrame = new SpriteFrame();
            _lblActivePoke = new Label
            {
                Text = "Aguardando Pokémon",
                Font = new Font("Segoe UI", 11.5f, FontStyle.Bold),
                ForeColor = Theme.TextPrimary,
                BackColor = Color.Transparent,
                UseMnemonic = false,
            };
            _hpBar = new HpBarControl();
            _lblHuntInfo = new Label
            {
                Text = "Hunt atual: -",
                ForeColor = Theme.TextMuted,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8.4f),
                AutoEllipsis = true,
                UseMnemonic = false,
            };
            _cmbHunts = new DarkComboBox { AccessibleName = "Escolher hunt", Placeholder = "Escolher hunt" };
            _btnChangeHunt = new PillButton { Text = "Trocar hunt", Enabled = false };
            _cmbHunts.SelectedIndexChanged += (s, e) => _btnChangeHunt.Enabled = _cmbHunts.SelectedItem is HuntItem;
            _btnChangeHunt.Click += (s, e) =>
            {
                var item = _cmbHunts.SelectedItem as HuntItem;
                if (item != null && !string.IsNullOrEmpty(item.Slug))
                {
                    SendActionAsync("set-hunt", new Dictionary<string, object> { { "slug", item.Slug } });
                }
            };
            _pokeCard.Controls.AddRange(new Control[] { _spriteFrame, _lblActivePoke, _hpBar, _lblHuntInfo, _cmbHunts, _btnChangeHunt });

            _metricsCard = new RoundedCard { CardTitle = "Desempenho da sessão" };
            _kpiKills = new KpiTile("Abates", Theme.Green);
            _kpiXp = new KpiTile("XP Ganho", Theme.BlueLight);
            _kpiGold = new KpiTile("Gold Ganho", Theme.Amber);
            _kpiCaps = new KpiTile("Capturas", Theme.Purple);
            _metricsCard.Controls.AddRange(new Control[] { _kpiKills, _kpiXp, _kpiGold, _kpiCaps });

            _invCard = new RoundedCard { CardTitle = "Mochila" };
            _invPoke = AddInvChip(_invCard, "Poke Ball");
            _invGreat = AddInvChip(_invCard, "Great Ball");
            _invSuper = AddInvChip(_invCard, "Super Ball");
            _invUltra = AddInvChip(_invCard, "Ultra Ball");
            _invBeast = AddInvChip(_invCard, "Beast Ball");
            _invPotion = AddInvChip(_invCard, "Small Potion");
            _invRevive = AddInvChip(_invCard, "Revive");

            _livesBox = new RoundedCard { CardTitle = "Recompensas de lives" };
            _lblLivesHead = new Label
            {
                Text = "Aguardando dados de recompensas…",
                ForeColor = Theme.TextPrimary,
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8.2f, FontStyle.Bold),
                UseMnemonic = false,
            };
            _lblLivesTw = new Label
            {
                Text = "Twitch: verificando...",
                ForeColor = Color.FromArgb(196, 181, 253),
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8f),
                UseMnemonic = false,
            };
            _lblLivesKk = new Label
            {
                Text = "Kick: verificando...",
                ForeColor = Color.FromArgb(134, 239, 172),
                BackColor = Color.Transparent,
                Font = new Font("Segoe UI", 8f),
                UseMnemonic = false,
            };
            _livesBox.Controls.AddRange(new Control[] { _lblLivesHead, _lblLivesTw, _lblLivesKk });

            _cfgCard = new RoundedCard { CardTitle = "Rotinas automáticas" };
            _settingsCard = new RoundedCard { CardTitle = "Preferências e limites" };
            _quickCard = new RoundedCard { CardTitle = "Ações rápidas" };
            _connectionCard = new RoundedCard { CardTitle = "Contas vinculadas" };
            _chkCaidos = new DarkToggleSwitch { Text = "Capturar Pokémon caídos" };
            _chkEconomy = new DarkToggleSwitch { Text = "Ativar economia do servidor" };
            _chkEconomyPingOnly = new DarkToggleSwitch { Text = "Só enviar ping no modo economia", OnColor = Theme.Teal };
            _chkStandby = new DarkToggleSwitch { Text = "Entrar em espera no erro 4001" };
            _chkRestock = new DarkToggleSwitch { Text = "Repor itens no mercado" };
            _chkPass = new DarkToggleSwitch { Text = "Resgatar o passe diário" };
            _chkPrey = new DarkToggleSwitch { Text = "Rolar o Prey diário" };
            _chkNativeHeal = new DarkToggleSwitch { Text = "Usar cura e Revive do jogo" };
            _chkLives = new DarkToggleSwitch { Text = "Coletar recompensas de lives", OnColor = Theme.Purple };

            _cfgCard.Controls.AddRange(new Control[]
            {
                _chkCaidos, _chkNativeHeal, _chkRestock, _chkPass, _chkPrey, _chkLives, _chkEconomy, _chkEconomyPingOnly, _chkStandby
            });

            _lblBallNormal = MakeFieldLabel("Bola para captura comum", _settingsCard);
            _cmbBallNormal = new DarkComboBox();
            _cmbBallNormal.Items.AddRange(new object[] { "auto", "poke", "great", "super", "ultra", "beast" });

            _lblBallShiny = MakeFieldLabel("Bola para shiny", _settingsCard);
            _cmbBallShiny = new DarkComboBox();
            _cmbBallShiny.Items.AddRange(new object[] { "best", "beast", "ultra", "super", "great", "poke" });

            _lblTargetBalls = MakeFieldLabel("Estoque alvo de bolas", _settingsCard);
            _numTargetBalls = new DarkStepper { Minimum = 10, Maximum = 5000, Increment = 10, Value = 50 };

            _lblTargetPotions = MakeFieldLabel("Estoque alvo de poções", _settingsCard);
            _numTargetPotions = new DarkStepper { Minimum = 0, Maximum = 5000, Increment = 10, Value = 40 };

            _lblTargetRevives = MakeFieldLabel("Estoque alvo de revives", _settingsCard);
            _numTargetRevives = new DarkStepper { Minimum = 0, Maximum = 5000, Increment = 5, Value = 20 };

            _lblReserveGold = MakeFieldLabel("Reserva mínima de gold", _settingsCard);
            _numReserveGold = new DarkStepper { Minimum = 0, Maximum = 100000000, Increment = 5000, Value = 0 };

            _lblLiveReward = MakeFieldLabel("Bônus das lives", _settingsCard);
            _cmbLiveReward = new DarkComboBox();
            _cmbLiveReward.Items.AddRange(new object[] { "xp", "captura", "shiny" });

            _lblLiveTwSlots = MakeFieldLabel("Lives na Twitch", _settingsCard);
            _numLiveTwitchSlots = new DarkStepper { Minimum = 1, Maximum = 12, Increment = 1, Value = 4 };

            _lblLiveKkSlots = MakeFieldLabel("Lives na Kick", _settingsCard);
            _numLiveKickSlots = new DarkStepper { Minimum = 1, Maximum = 12, Increment = 1, Value = 2 };
            _lblGuideMode = MakeFieldLabel("Acompanhamento /hunt", _settingsCard);
            _lblGuideMetric = MakeFieldLabel("Prioridade do /hunt", _settingsCard);
            _cmbGuideMode = new DarkComboBox();
            _cmbGuideMode.Items.AddRange(new object[] { "Desligado", "Avisar", "Trocar automaticamente" });
            _cmbGuideMetric = new DarkComboBox();
            _cmbGuideMetric.Items.AddRange(new object[] { "XP/h", "Ouro/h", "Shiny/h", "Otimizado" });
            _settingsCard.Controls.AddRange(new Control[] { _cmbGuideMode, _cmbGuideMetric });

            _btnLoginTwitch = new PillButton { Text = "Conectar Twitch" };
            _btnLoginKick = new PillButton { Text = "Conectar Kick" };
            _btnLoginPokeIdle = new PillButton { Text = "Logar PokeIdle", BgColor = Theme.Blue, BorderColor = Theme.BlueLight };
            _lblBrowserProfile = MakeFieldLabel("Perfil do navegador", _connectionCard);
            _cmbBrowserProfile = new DarkComboBox { AccessibleName = "Perfil do navegador", Placeholder = "Perfil isolado desta conta" };
            _cmbBrowserProfile.SelectedIndexChanged += (s, e) =>
            {
                if (_loadingProfile) return;
                var item = _cmbBrowserProfile.SelectedItem as ProfileItem;
                if (item != null)
                {
                    SendActionAsync("set-config", new Dictionary<string, object>
                    {
                        { "config", new Dictionary<string, object> { { "browserProfile", item.Id ?? "" } } }
                    });
                }
            };
            _pokeLoginState = MakeFieldLabel("PokeIdle", _connectionCard);
            _twitchLoginState = MakeFieldLabel("Twitch", _connectionCard);
            _kickLoginState = MakeFieldLabel("Kick", _connectionCard);

            _btnLoginTwitch.Click += (s, e) =>
            {
                if (_currentLoginInProgress == "twitch") SendActionAsync("cancel-login");
                else SendActionAsync("login-twitch", new Dictionary<string, object> { { "interactive", true } });
            };
            _btnLoginKick.Click += (s, e) =>
            {
                if (_currentLoginInProgress == "kick") SendActionAsync("cancel-login");
                else SendActionAsync("login-kick", new Dictionary<string, object> { { "interactive", true } });
            };
            _btnLoginPokeIdle.Click += (s, e) =>
            {
                if (_currentLoginInProgress == "pokeidle")
                {
                    SendActionAsync("cancel-login");
                }
                else
                {
                    SendActionAsync("login-pokeidle", new Dictionary<string, object> { { "interactive", true } });
                }
            };

            _btnRestockNow = new PillButton { Text = "Repor itens" };
            _btnPassNow = new PillButton { Text = "Resgatar passe" };
            _btnPreyNow = new PillButton { Text = "Rolar Prey" };
            _btnLivesNow = new PillButton { Text = "Coletar das lives" };
            _btnSaveCfg = new PillButton { Text = "Salvar alterações", BgColor = Theme.Blue, BorderColor = Theme.BlueLight, Enabled = false };

            _btnRestockNow.Click += (s, e) => SendActionAsync("restock-now");
            _btnPassNow.Click += (s, e) => SendActionAsync("claim-pass");
            _btnPreyNow.Click += (s, e) => SendActionAsync("roll-prey");
            _btnLivesNow.Click += (s, e) => SendActionAsync("run-lives");
            _btnSaveCfg.Click += (s, e) => SaveConfig();

            EventHandler dirtyHandler = (s, e) => { if (!_loadingConfig) SetConfigDirty(true); };
            foreach (var sw in new[] { _chkCaidos, _chkEconomy, _chkEconomyPingOnly, _chkStandby, _chkRestock, _chkPass, _chkPrey, _chkNativeHeal, _chkLives })
            {
                sw.CheckedChanged += dirtyHandler;
            }
            _cmbBallNormal.SelectedIndexChanged += dirtyHandler;
            _cmbGuideMode.SelectedIndexChanged += dirtyHandler;
            _cmbGuideMetric.SelectedIndexChanged += dirtyHandler;
            _cmbBallShiny.SelectedIndexChanged += dirtyHandler;
            _cmbLiveReward.SelectedIndexChanged += dirtyHandler;
            _numTargetBalls.ValueChanged += dirtyHandler;
            _numTargetPotions.ValueChanged += dirtyHandler;
            _numTargetRevives.ValueChanged += dirtyHandler;
            _numReserveGold.ValueChanged += dirtyHandler;
            _numLiveTwitchSlots.ValueChanged += dirtyHandler;
            _numLiveKickSlots.ValueChanged += dirtyHandler;

            _settingsCard.Controls.AddRange(new Control[]
            {
                _cmbBallNormal, _cmbBallShiny, _cmbLiveReward,
                _numTargetBalls, _numTargetPotions, _numTargetRevives, _numReserveGold, _numLiveTwitchSlots, _numLiveKickSlots
            });

            _logCard = new RoundedCard { CardTitle = "Registro de eventos" };
            _btnImportLiveTokens = new PillButton { Text = "Colar token Twitch/Kick" };
            _btnImportLiveTokens.Click += (s, e) => ShowImportLiveTokensDialog();
            _btnImportSession = new PillButton { Text = "Colar sessão" };
            _btnImportSession.Click += (s, e) => ShowImportSessionDialog();
            _btnReloadSess = new PillButton { Text = "Recarregar sessão" };
            _btnReloadSess.Click += (s, e) => SendActionAsync("reload-session");

            _logWrapper = new Panel { BackColor = Color.FromArgb(7, 11, 20), Padding = new Padding(6) };
            _rtbLogs = new RichTextBox
            {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                BorderStyle = BorderStyle.None,
                BackColor = Color.FromArgb(7, 11, 20),
                ForeColor = Theme.TextPrimary,
                Font = new Font("Consolas", 8.6f),
                WordWrap = true,
                DetectUrls = false,
                ScrollBars = RichTextBoxScrollBars.Vertical,
                Text = "Os eventos da sessão aparecem aqui.",
            };
            _logWrapper.Controls.Add(_rtbLogs);
            _logCard.Controls.Add(_logWrapper);

            _quickCard.Controls.AddRange(new Control[] { _btnRestockNow, _btnPassNow, _btnPreyNow, _btnLivesNow });
            _connectionCard.Controls.AddRange(new Control[] { _cmbBrowserProfile, _btnLoginPokeIdle, _btnLoginTwitch, _btnLoginKick, _btnImportLiveTokens, _btnImportSession, _btnReloadSess });
            _pages[(int)Page.Overview].Controls.AddRange(new Control[] { _pokeCard, _metricsCard, _invCard, _quickCard });
            var automation = _pages[(int)Page.Automation];
            automation.Controls.AddRange(new Control[] { _cfgCard, _settingsCard, _btnSaveCfg });
            _configHint = MakeFieldLabel("", automation);
            _configHint.Font = new Font("Segoe UI", 9f);
            SetConfigDirty(false);
            _pages[(int)Page.Connections].Controls.AddRange(new Control[] { _connectionCard, _livesBox });
            _pages[(int)Page.Activity].Controls.Add(_logCard);
            ShowPage(Page.Overview);
        }

        private void ShowPage(Page page)
        {
            _page = page;
            for (int i = 0; i < _pages.Length; i++)
            {
                bool selected = i == (int)page;
                _pages[i].Visible = selected;
                _navigation[i].BgColor = selected ? Color.FromArgb(30, 54, 93) : Theme.BgTile;
                _navigation[i].BorderColor = selected ? Theme.BlueLight : Theme.BorderSubtle;
            }

            _pageTitle.Text = _navigation[(int)page].Text;
            switch (page)
            {
                case Page.Overview:
                    _pageDescription.Text = "Acompanhe a hunt, o desempenho e os itens da conta.";
                    break;
                case Page.Automation:
                    _pageDescription.Text = "Escolha as rotinas do bot e ajuste os limites de cada uma.";
                    break;
                case Page.Connections:
                    _pageDescription.Text = "Gerencie as contas do jogo e das plataformas de live.";
                    break;
                case Page.Activity:
                    _pageDescription.Text = "Acompanhe comandos, recompensas e avisos da sessão.";
                    break;
            }
            _workspace.AutoScrollPosition = Point.Empty;
            LayoutContent();
        }

        private void LayoutContent()
        {
            const int pad = 16;
            const int gap = 12;
            const int navWidth = 158;
            const int workspaceTop = 172;
            int width = ClientSize.Width;
            int height = ClientSize.Height;
            if (width < 400 || height < 300) return;

            SuspendLayout();
            try
            {
                _headerCard.Bounds = new Rectangle(pad, pad, width - pad * 2, 74);
                LayoutHeader(_headerCard.Width);

                for (int i = 0; i < _navigation.Count; i++)
                    _navigation[i].Bounds = new Rectangle(pad, 108 + i * 43, navWidth, 36);

                _btnWeb.Bounds = new Rectangle(pad, height - 95, navWidth, 36);
                _btnTray.Bounds = new Rectangle(pad, height - 52, navWidth, 36);

                int pageX = pad + navWidth + 20;
                int pageW = width - pageX - pad;
                int pageH = height - workspaceTop - pad;
                _pageTitle.Bounds = new Rectangle(pageX, 103, pageW, 38);
                _pageDescription.Bounds = new Rectangle(pageX + 2, 143, pageW - 2, 20);
                _workspace.Bounds = new Rectangle(pageX, workspaceTop, pageW, pageH);

                int minHeight = _page == Page.Activity ? 200 : _page == Page.Automation ? 488 : _page == Page.Connections ? 480 : 430;
                int contentHeight = Math.Max(pageH, minHeight);
                int contentWidth = pageW - (contentHeight > pageH ? SystemInformation.VerticalScrollBarWidth : 0);
                _pageContent.Size = new Size(contentWidth, contentHeight);
                _workspace.AutoScrollMinSize = new Size(0, contentHeight);

                int leftW = (contentWidth - gap) / 2;
                int rightX = leftW + gap;
                int rightW = contentWidth - rightX;
                switch (_page)
                {
                    case Page.Overview:
                        _pokeCard.Bounds = new Rectangle(0, 0, leftW, 222);
                        _metricsCard.Bounds = new Rectangle(rightX, 0, rightW, 222);
                        _invCard.Bounds = new Rectangle(0, 234, leftW, 196);
                        _quickCard.Bounds = new Rectangle(rightX, 234, rightW, 196);
                        LayoutPokeCard(leftW);
                        LayoutMetricsCard(rightW);
                        LayoutInventory(leftW);
                        LayoutQuickActions(rightW);
                        break;
                    case Page.Automation:
                        _cfgCard.Bounds = new Rectangle(0, 0, leftW, 378);
                        _settingsCard.Bounds = new Rectangle(rightX, 0, rightW, 438);
                        LayoutAutomation(leftW, rightW);
                        _btnSaveCfg.Bounds = new Rectangle(contentWidth - 162, 450, 162, 36);
                        _configHint.Bounds = new Rectangle(2, 458, contentWidth - 180, 20);
                        break;
                    case Page.Connections:
                        _connectionCard.Bounds = new Rectangle(0, 0, contentWidth, 286);
                        _livesBox.Bounds = new Rectangle(0, 298, contentWidth, 172);
                        LayoutConnections(contentWidth);
                        break;
                    case Page.Activity:
                        _logCard.Bounds = new Rectangle(0, 0, contentWidth, contentHeight);
                        _logWrapper.Bounds = new Rectangle(pad, 46, contentWidth - pad * 2, contentHeight - 62);
                        break;
                }
            }
            finally
            {
                ResumeLayout(true);
            }
        }

        private void LayoutHeader(int width)
        {
            _lblTitle.Bounds = new Rectangle(16, 9, 112, 32);
            _statusPill.Bounds = new Rectangle(134, 14, 130, 25);
            _lblTrainerLine.Bounds = new Rectangle(17, 44, width - 504, 20);

            _btnStart.Bounds = new Rectangle(width - 327, 19, 97, 36);
            _btnPause.Bounds = new Rectangle(width - 222, 19, 97, 36);
            _btnToggleGame.Bounds = new Rectangle(width - 117, 19, 101, 36);
            _btnLinkedGame.Bounds = new Rectangle(width - 474, 19, 139, 36);
        }

        private void LayoutPokeCard(int width)
        {
            _spriteFrame.Bounds = new Rectangle(16, 49, 74, 74);
            int infoWidth = width - 120;
            _lblActivePoke.Bounds = new Rectangle(104, 51, infoWidth, 25);
            _hpBar.Bounds = new Rectangle(104, 83, infoWidth, 21);
            _lblHuntInfo.Bounds = new Rectangle(16, 135, width - 32, 20);
            _cmbHunts.Bounds = new Rectangle(16, 170, width - 145, 32);
            _btnChangeHunt.Bounds = new Rectangle(width - 121, 169, 105, 32);
        }

        private void LayoutMetricsCard(int width)
        {
            int tileWidth = (width - 42) / 2;
            int secondX = 26 + tileWidth;
            _kpiKills.Bounds = new Rectangle(16, 46, tileWidth, 76);
            _kpiXp.Bounds = new Rectangle(secondX, 46, width - secondX - 16, 76);
            _kpiGold.Bounds = new Rectangle(16, 131, tileWidth, 76);
            _kpiCaps.Bounds = new Rectangle(secondX, 131, width - secondX - 16, 76);
        }

        private void LayoutInventory(int width)
        {
            int tileWidth = (width - 40) / 2;
            for (int i = 0; i < _invChips.Count; i++)
            {
                int x = 16 + i % 2 * (tileWidth + 8);
                _invChips[i].Bounds = new Rectangle(x, 46 + i / 2 * 34, tileWidth, 27);
            }
        }

        private void LayoutQuickActions(int width)
        {
            int tileWidth = (width - 42) / 2;
            int secondX = 26 + tileWidth;
            _btnRestockNow.Bounds = new Rectangle(16, 49, tileWidth, 53);
            _btnPassNow.Bounds = new Rectangle(secondX, 49, width - secondX - 16, 53);
            _btnPreyNow.Bounds = new Rectangle(16, 113, tileWidth, 53);
            _btnLivesNow.Bounds = new Rectangle(secondX, 113, width - secondX - 16, 53);
        }

        private void LayoutAutomation(int leftWidth, int rightWidth)
        {
            Control[] switches = { _chkCaidos, _chkNativeHeal, _chkRestock, _chkPass, _chkPrey, _chkLives,
                _chkEconomy, _chkEconomyPingOnly, _chkStandby };
            for (int i = 0; i < switches.Length; i++)
                switches[i].Bounds = new Rectangle(16, 46 + i * 33 + (i >= 6 ? 13 : 0), leftWidth - 32, 26);

            int colWidth = (rightWidth - 44) / 2;
            int secondX = 28 + colWidth;
            LayoutSetting(_lblBallNormal, _cmbBallNormal, 16, 48, colWidth);
            LayoutSetting(_lblBallShiny, _cmbBallShiny, secondX, 48, colWidth);
            LayoutSetting(_lblTargetBalls, _numTargetBalls, 16, 110, colWidth);
            LayoutSetting(_lblTargetPotions, _numTargetPotions, secondX, 110, colWidth);
            LayoutSetting(_lblReserveGold, _numReserveGold, 16, 172, colWidth);
            LayoutSetting(_lblTargetRevives, _numTargetRevives, secondX, 172, colWidth);
            LayoutSetting(_lblLiveReward, _cmbLiveReward, 16, 248, colWidth);
            LayoutSetting(_lblLiveTwSlots, _numLiveTwitchSlots, 16, 310, colWidth);
            LayoutSetting(_lblLiveKkSlots, _numLiveKickSlots, secondX, 310, colWidth);
            LayoutSetting(_lblGuideMode, _cmbGuideMode, 16, 372, colWidth);
            LayoutSetting(_lblGuideMetric, _cmbGuideMetric, secondX, 372, colWidth);
        }

        private static void LayoutSetting(Label label, Control input, int x, int y, int width)
        {
            label.Bounds = new Rectangle(x, y, width, 19);
            input.Bounds = new Rectangle(x, y + 21, width, 28);
            input.AccessibleName = label.Text;
        }

        private void LayoutConnections(int width)
        {
            _lblBrowserProfile.Bounds = new Rectangle(16, 53, 170, 25);
            _cmbBrowserProfile.Bounds = new Rectangle(194, 48, Math.Max(180, width - 210), 30);

            Label[] labels = { _pokeLoginState, _twitchLoginState, _kickLoginState };
            Control[] buttons = { _btnLoginPokeIdle, _btnLoginTwitch, _btnLoginKick };
            for (int i = 0; i < labels.Length; i++)
            {
                int y = 92 + i * 45;
                labels[i].Bounds = new Rectangle(16, y + 7, width - 214, 25);
                buttons[i].Bounds = new Rectangle(width - 188, y, 172, 33);
            }
            _btnImportLiveTokens.Bounds = new Rectangle(16, 232, 186, 33);
            _btnImportSession.Bounds = new Rectangle(width - 368, 232, 172, 33);
            _btnReloadSess.Bounds = new Rectangle(width - 188, 232, 172, 33);
            _lblLivesHead.Bounds = new Rectangle(16, 47, width - 32, 21);
            _lblLivesTw.Bounds = new Rectangle(16, 75, width - 32, 36);
            _lblLivesKk.Bounds = new Rectangle(16, 120, width - 32, 36);
        }

        private void SetupTrayIcon()
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add("Abrir Painel Desktop", null, (s, e) => RestoreFromTray());
            menu.Items.Add("Abrir Painel Web", null, (s, e) => OpenWebPanel());
            menu.Items.Add("Abrir Lives Oficiais", null, (s, e) => SendActionAsync("open-lives"));
            var accounts = new ToolStripMenuItem("Paineis por conta");
            for (int i = 1; i <= 4; i++)
            {
                int account = i;
                if (account == _account) continue;
                accounts.DropDownItems.Add("Conta " + account, null, (s, e) =>
                    Process.Start(Application.ExecutablePath, "--account " + account));
            }
            menu.Items.Add(accounts);
            menu.Items.Add("-");
            menu.Items.Add("Iniciar / Reconectar", null, (s, e) => SendActionAsync("start"));
            menu.Items.Add("Pausar (Navegador)", null, (s, e) => SendActionAsync("pause"));
            menu.Items.Add("Restock Agora", null, (s, e) => SendActionAsync("restock-now"));
            menu.Items.Add("-");
            menu.Items.Add("Sair do Nexo PokeBot", null, (s, e) => Close());

            _trayIcon = new NotifyIcon
            {
                Icon = Icon ?? SystemIcons.Application,
                Text = "Nexo PokeBot v1.0",
                ContextMenuStrip = menu,
                Visible = true,
            };
            _trayIcon.DoubleClick += (s, e) => RestoreFromTray();
        }

        private void MinimizeToTray()
        {
            Hide();
            ShowInTaskbar = false;
            if (_trayIcon != null)
            {
                _trayIcon.ShowBalloonTip(1500, "PokeBot Desktop", "Continuando em segundo plano na bandeja.", ToolTipIcon.Info);
            }
        }

        private void RestoreFromTray()
        {
            Show();
            WindowState = FormWindowState.Normal;
            ShowInTaskbar = true;
            Activate();
        }

        private void OpenWebPanel()
        {
            SendActionAsync("open-panel");
        }

        private static string FindChromiumBrowserExe()
        {
            string configured = Environment.GetEnvironmentVariable("POKEBOT_BROWSER_EXE");
            if (!string.IsNullOrWhiteSpace(configured)) return File.Exists(configured) ? configured : null;
            string[] candidates = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
            };
            try
            {
                const string key = @"HKEY_CURRENT_USER\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice";
                string id = Convert.ToString(Microsoft.Win32.Registry.GetValue(key, "ProgId", ""));
                string preferred = id.StartsWith("MSEdgeHTM", StringComparison.OrdinalIgnoreCase) ? "msedge.exe"
                    : id.StartsWith("BraveHTML", StringComparison.OrdinalIgnoreCase) ? "brave.exe"
                    : id.StartsWith("ChromeHTML", StringComparison.OrdinalIgnoreCase) ? "chrome.exe" : "";
                foreach (string path in candidates)
                    if (Path.GetFileName(path) == preferred && File.Exists(path)) return path;
            }
            catch (System.Security.SecurityException) { }
            catch (UnauthorizedAccessException) { }
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            return null;
        }

        private void LoadPokemonSpriteAsync(int speciesId, bool shiny)
        {
            if (speciesId <= 0) return;
            string key = speciesId + ":" + (shiny ? "1" : "0");
            if (key == _lastSpriteKey) return;
            _lastSpriteKey = key;

            Image cached;
            if (_spriteCache.TryGetValue(key, out cached))
            {
                _spriteFrame.SetSprite(cached);
                return;
            }

            string url = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/" + (shiny ? "shiny/" : "") + speciesId + ".png";
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    using (var wc = new WebClient())
                    {
                        byte[] bytes = wc.DownloadData(url);
                        using (var ms = new MemoryStream(bytes))
                        using (var raw = Image.FromStream(ms))
                        {
                            var bmp = new Bitmap(raw);
                            if (!_isClosing && IsHandleCreated)
                            {
                                BeginInvoke((Action)(() =>
                                {
                                    _spriteCache[key] = bmp;
                                    if (_lastSpriteKey == key) _spriteFrame.SetSprite(bmp);
                                }));
                            }
                        }
                    }
                }
                catch { }
            });
        }

        private void StartBackendAndPolling()
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                if (!IsBackendAlive())
                {
                    StartNodeServerProcess();
                }
                _pollTimer = new System.Threading.Timer(__ => PollServerOnce(), null, 250, 1000);
            });
        }

        private bool IsBackendAlive()
        {
            try
            {
                using (var tcp = new TcpClient())
                {
                    IAsyncResult ar = tcp.BeginConnect("127.0.0.1", ServerPort, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(150)) return false;
                    tcp.EndConnect(ar);
                }
                using (var wc = new WebClient { Proxy = null, Encoding = Encoding.UTF8 })
                {
                    wc.Headers["X-Nexo-Token"] = _apiToken;
                    string json = wc.DownloadString(BaseUrl + "/api/status");
                    return !string.IsNullOrEmpty(json);
                }
            }
            catch (WebException wex)
            {
                // 401: já existe um painel nessa porta, mas iniciado por outro processo (outro token).
                var resp = wex.Response as HttpWebResponse;
                if (resp != null && resp.StatusCode == HttpStatusCode.Unauthorized)
                {
                    _backendError = "Já existe um Nexo PokeBot rodando na porta " + ServerPort + " (iniciado por outro processo). Feche-o e abra de novo.";
                    return true;
                }
                return false;
            }
            catch { return false; }
        }

        private void StartNodeServerProcess()
        {
            if (string.IsNullOrEmpty(_projectRoot))
            {
                _backendError = "Abra o executável na pasta do projeto ou em dist.";
                return;
            }
            string scriptPath = Path.Combine(_projectRoot, "src", "headless", "gui-server.mjs");
            if (!File.Exists(scriptPath)) return;

            string nodeExe = FindNodeExe();
            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + scriptPath + "\" --account " + _account + " --parent-pid " + Process.GetCurrentProcess().Id,
                WorkingDirectory = _projectRoot,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            psi.EnvironmentVariables["NEXO_API_TOKEN"] = _apiToken;
            try
            {
                _nodeProcess = Process.Start(psi);
                _ownsNodeProcess = _nodeProcess != null;
                if (_ownsNodeProcess)
                {
                    _nodeProcess.ErrorDataReceived += (s, e) =>
                    {
                        if (!string.IsNullOrWhiteSpace(e.Data) &&
                            (e.Data.Contains("Error") || e.Data.Contains("Node.js")))
                            _backendError = e.Data;
                    };
                    _nodeProcess.BeginErrorReadLine();
                }
            }
            catch (Exception err) { _backendError = "Falha ao iniciar Node.js: " + err.Message; }
        }

        private void PollServerOnce()
        {
            if (_isClosing) return;
            if (!Monitor.TryEnter(_pollLock)) return;
            try
            {
                using (var wc = new WebClient { Proxy = null, Encoding = Encoding.UTF8 })
                {
                    wc.Headers["X-Nexo-Token"] = _apiToken;
                    string raw = wc.DownloadString(BaseUrl + "/api/status");
                    var data = _json.Deserialize<Dictionary<string, object>>(raw);
                    if (!_isClosing && IsHandleCreated && data != null)
                    {
                        BeginInvoke((Action)(() => ApplySnapshot(data)));
                    }
                }
            }
            catch
            {
                if (!_isClosing && IsHandleCreated)
                {
                    BeginInvoke((Action)(() =>
                    {
                        _statusPill.SetStatus("OFFLINE", Theme.Red, Color.FromArgb(45, 18, 26));
                        _lblTrainerLine.Text = "Conta " + _account + "  ·  " + (_backendError ?? "Aguardando servidor local…");
                    }));
                }
            }
            finally
            {
                Monitor.Exit(_pollLock);
            }
        }

        private void SendActionAsync(string action, Dictionary<string, object> extra = null, Action<bool> onComplete = null)
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    var body = new Dictionary<string, object> { { "action", action } };
                    if (extra != null)
                    {
                        foreach (var kv in extra) body[kv.Key] = kv.Value;
                    }
                    using (var wc = new WebClient { Proxy = null, Encoding = Encoding.UTF8 })
                    {
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                        wc.Headers["X-Nexo-Token"] = _apiToken;
                        wc.UploadString(BaseUrl + "/api/action", "POST", _json.Serialize(body));
                    }
                    if (onComplete != null && !_isClosing && IsHandleCreated)
                        BeginInvoke((Action)(() => onComplete(true)));
                    PollServerOnce();
                }
                catch (WebException wex)
                {
                    string detail = wex.Message;
                    try
                    {
                        if (wex.Response != null)
                        {
                            using (var sr = new StreamReader(wex.Response.GetResponseStream(), Encoding.UTF8))
                            {
                                string errBody = sr.ReadToEnd();
                                var errObj = _json.Deserialize<Dictionary<string, object>>(errBody);
                                string serverErr = Str(errObj, "error", "");
                                if (!string.IsNullOrEmpty(serverErr)) detail = serverErr;
                            }
                        }
                    }
                    catch { }

                    if (!_isClosing && IsHandleCreated)
                    {
                        BeginInvoke((Action)(() =>
                        {
                            if (onComplete != null) onComplete(false);
                            MessageBox.Show(this, detail, "PokeBot");
                        }));
                    }
                }
                catch (Exception err)
                {
                    if (!_isClosing && IsHandleCreated)
                    {
                        BeginInvoke((Action)(() =>
                        {
                            if (onComplete != null) onComplete(false);
                            MessageBox.Show(this, "Falha ao enviar o comando ao servidor local. " + err.Message, "PokeBot");
                        }));
                    }
                }
            });
        }

        private void SetConfigDirty(bool dirty)
        {
            _configDirty = dirty;
            _btnSaveCfg.Enabled = dirty && !_savingConfig;
            _configHint.Text = _savingConfig ? "Salvando alterações…" : dirty ? "Alterações pendentes" : "";
            _configHint.ForeColor = dirty ? Theme.Amber : Theme.TextMuted;
        }

        private void SaveConfig()
        {
            var cfg = new Dictionary<string, object>
            {
                { "caidosEnabled", _chkCaidos.Checked },
                { "economyMode", _chkEconomy.Checked ? "on" : "auto" },
                { "economyPingOnly", _chkEconomyPingOnly.Checked },
                { "standbyOn4001", _chkStandby.Checked },
                { "restockEnabled", _chkRestock.Checked },
                { "dailyPassEnabled", _chkPass.Checked },
                { "preyEnabled", _chkPrey.Checked },
                { "ensureNativeAutoHeal", _chkNativeHeal.Checked },
                { "liveEnabled", _chkLives.Checked },
                { "preferredBall", _cmbBallNormal.SelectedItem != null ? _cmbBallNormal.SelectedItem.ToString() : "auto" },
                { "shinyBall", _cmbBallShiny.SelectedItem != null ? _cmbBallShiny.SelectedItem.ToString() : "best" },
                { "liveRewardType", _cmbLiveReward.SelectedItem != null ? _cmbLiveReward.SelectedItem.ToString() : "xp" },
                { "huntGuideMode", GuideModes[Math.Max(0, _cmbGuideMode.SelectedIndex)] },
                { "huntGuideMetric", GuideMetrics[Math.Max(0, _cmbGuideMetric.SelectedIndex)] },
                { "liveMaxTwitchSlots", (int)_numLiveTwitchSlots.Value },
                { "liveMaxKickSlots", (int)_numLiveKickSlots.Value },
                { "targetBalls", (int)_numTargetBalls.Value },
                { "targetPotions", (int)_numTargetPotions.Value },
                { "targetRevives", (int)_numTargetRevives.Value },
                { "restockRevive", _numTargetRevives.Value > 0 },
                { "minGoldReserve", _numReserveGold.Value },
            };
            _savingConfig = true;
            SetConfigDirty(false);
            SendActionAsync("set-config", new Dictionary<string, object> { { "config", cfg } }, success =>
            {
                _savingConfig = false;
                SetConfigDirty(!success || _configDirty);
                if (success && !_configDirty) _configHint.Text = "Alterações salvas";
            });
        }

        private void ShowImportLiveTokensDialog()
        {
            using (var dlg = new Form())
            {
                dlg.Text = "Colar tokens Twitch / Kick - Conta " + _account;
                dlg.Size = new Size(540, 290);
                dlg.StartPosition = FormStartPosition.CenterParent;
                dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
                dlg.MaximizeBox = false;
                dlg.MinimizeBox = false;
                dlg.BackColor = Theme.BgWindow;
                dlg.ForeColor = Theme.TextPrimary;
                dlg.Font = new Font("Segoe UI", 9f);

                dlg.HandleCreated += (s, e) =>
                {
                    try
                    {
                        int useDark = 1;
                        if (DwmSetWindowAttribute(dlg.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, 4) != 0)
                            DwmSetWindowAttribute(dlg.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref useDark, 4);
                        int captionBgr = 0x001A0E09;
                        DwmSetWindowAttribute(dlg.Handle, DWMWA_CAPTION_COLOR, ref captionBgr, 4);
                    }
                    catch { }
                };

                var lblInfo = new Label
                {
                    Text = "No navegador onde você já está logado, abra F12 -> Application -> Cookies e copie o valor de auth-token (twitch.tv) e/ou session_token (kick.com):",
                    Location = new Point(16, 14),
                    Size = new Size(492, 38),
                    ForeColor = Theme.TextMuted,
                    BackColor = Color.Transparent,
                };
                var lblTw = new Label
                {
                    Text = "Twitch (cookie auth-token):",
                    Location = new Point(16, 62),
                    Size = new Size(492, 18),
                    ForeColor = Theme.TextPrimary,
                    BackColor = Color.Transparent,
                    Font = new Font("Segoe UI", 8.4f, FontStyle.Bold),
                };
                var txtTw = new TextBox
                {
                    Location = new Point(16, 84),
                    Size = new Size(492, 24),
                    BackColor = Theme.BgInput,
                    ForeColor = Theme.TextPrimary,
                    BorderStyle = BorderStyle.FixedSingle,
                    UseSystemPasswordChar = true,
                    Font = new Font("Consolas", 9f),
                };
                var lblKk = new Label
                {
                    Text = "Kick (cookie session_token):",
                    Location = new Point(16, 122),
                    Size = new Size(492, 18),
                    ForeColor = Theme.TextPrimary,
                    BackColor = Color.Transparent,
                    Font = new Font("Segoe UI", 8.4f, FontStyle.Bold),
                };
                var txtKk = new TextBox
                {
                    Location = new Point(16, 144),
                    Size = new Size(492, 24),
                    BackColor = Theme.BgInput,
                    ForeColor = Theme.TextPrimary,
                    BorderStyle = BorderStyle.FixedSingle,
                    UseSystemPasswordChar = true,
                    Font = new Font("Consolas", 9f),
                };
                var btnCancel = new PillButton
                {
                    Text = "Cancelar",
                    Location = new Point(298, 198),
                    Size = new Size(98, 34),
                };
                var btnConfirm = new PillButton
                {
                    Text = "Salvar tokens",
                    BgColor = Theme.Blue,
                    BorderColor = Theme.BlueLight,
                    Location = new Point(404, 198),
                    Size = new Size(104, 34),
                };

                btnCancel.Click += (s, e) => dlg.Close();
                btnConfirm.Click += (s, e) =>
                {
                    string tw = (txtTw.Text ?? "").Trim();
                    string kk = (txtKk.Text ?? "").Trim();
                    if (string.IsNullOrEmpty(tw) && string.IsNullOrEmpty(kk))
                    {
                        MessageBox.Show(dlg, "Informe pelo menos um token (Twitch ou Kick).", "PokeBot");
                        return;
                    }
                    btnConfirm.Enabled = false;
                    SendActionAsync("import-live-tokens", new Dictionary<string, object>
                    {
                        { "twitchToken", tw },
                        { "kickToken", kk },
                    }, ok =>
                    {
                        if (ok) dlg.Close();
                        else btnConfirm.Enabled = true;
                    });
                };

                dlg.Controls.AddRange(new Control[] { lblInfo, lblTw, txtTw, lblKk, txtKk, btnCancel, btnConfirm });
                dlg.ShowDialog(this);
            }
        }

        private void ShowImportSessionDialog()
        {
            using (var dlg = new Form())
            {
                dlg.Text = "Colar sessão do PokeIdle - Conta " + _account;
                dlg.Size = new Size(560, 320);
                dlg.MinimumSize = new Size(460, 280);
                dlg.StartPosition = FormStartPosition.CenterParent;
                dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
                dlg.MaximizeBox = false;
                dlg.MinimizeBox = false;
                dlg.BackColor = Theme.BgWindow;
                dlg.ForeColor = Theme.TextPrimary;
                dlg.Font = new Font("Segoe UI", 9f);

                dlg.HandleCreated += (s, e) =>
                {
                    try
                    {
                        int useDark = 1;
                        if (DwmSetWindowAttribute(dlg.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, 4) != 0)
                            DwmSetWindowAttribute(dlg.Handle, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref useDark, 4);
                        int captionBgr = 0x001A0E09;
                        DwmSetWindowAttribute(dlg.Handle, DWMWA_CAPTION_COLOR, ref captionBgr, 4);
                    }
                    catch { }
                };

                var lblInfo = new Label
                {
                    Text = "Cole o JSON copiado pelo botão \"Copiar Sessão Headless\" no HUD ou pelo comando localStorage.getItem('sessao') no console do navegador:",
                    Location = new Point(16, 14),
                    Size = new Size(512, 38),
                    ForeColor = Theme.TextMuted,
                    BackColor = Color.Transparent,
                };
                var txtRaw = new TextBox
                {
                    Multiline = true,
                    ScrollBars = ScrollBars.Vertical,
                    Location = new Point(16, 58),
                    Size = new Size(512, 166),
                    BackColor = Theme.BgInput,
                    ForeColor = Theme.TextPrimary,
                    BorderStyle = BorderStyle.FixedSingle,
                    Font = new Font("Consolas", 8.8f),
                };
                var btnPaste = new PillButton
                {
                    Text = "Colar da área de transferência",
                    Location = new Point(16, 236),
                    Size = new Size(200, 34),
                };
                var btnCancel = new PillButton
                {
                    Text = "Cancelar",
                    Location = new Point(318, 236),
                    Size = new Size(98, 34),
                };
                var btnConfirm = new PillButton
                {
                    Text = "Importar",
                    BgColor = Theme.Blue,
                    BorderColor = Theme.BlueLight,
                    Location = new Point(424, 236),
                    Size = new Size(104, 34),
                };

                btnPaste.Click += (s, e) =>
                {
                    try
                    {
                        if (Clipboard.ContainsText()) txtRaw.Text = Clipboard.GetText().Trim();
                    }
                    catch { }
                };
                btnCancel.Click += (s, e) => dlg.Close();
                btnConfirm.Click += (s, e) =>
                {
                    string raw = (txtRaw.Text ?? "").Trim();
                    if (string.IsNullOrEmpty(raw))
                    {
                        MessageBox.Show(dlg, "Cole o JSON ou token da sessão antes de importar.", "PokeBot");
                        return;
                    }
                    btnConfirm.Enabled = false;
                    SendActionAsync("import-session", new Dictionary<string, object> { { "raw", raw } }, ok =>
                    {
                        if (ok) dlg.Close();
                        else btnConfirm.Enabled = true;
                    });
                };

                dlg.Controls.AddRange(new Control[] { lblInfo, txtRaw, btnPaste, btnCancel, btnConfirm });
                dlg.ShowDialog(this);
            }
        }

        private void ApplySnapshot(Dictionary<string, object> data)
        {
            string status = Str(data, "status", "disconnected");
            ApplyStatusBadge(status);
            _btnReloadSess.Text = string.IsNullOrEmpty(Str(data, "browserProfile", ""))
                ? "Recarregar sessão" : "Usar sessão do Chrome";

            var profiles = List(data, "browserProfiles");
            string profileSetting = Str(data, "browserProfileSetting", "");
            if (profiles != null && profiles.Count > 0)
            {
                var sigBuilder = new StringBuilder();
                sigBuilder.Append(profileSetting).Append("|");
                for (int i = 0; i < profiles.Count; i++)
                {
                    var p = profiles[i] as Dictionary<string, object>;
                    if (p == null) continue;
                    sigBuilder.Append(Str(p, "id", "")).Append("=").Append(Str(p, "label", "")).Append(";");
                }
                string profSig = sigBuilder.ToString();
                if (profSig != _lastProfileSignature && !_cmbBrowserProfile.DroppedDown)
                {
                    _lastProfileSignature = profSig;
                    _loadingProfile = true;
                    try
                    {
                        _cmbBrowserProfile.BeginUpdate();
                        _cmbBrowserProfile.Items.Clear();
                        int selIdx = 0;
                        for (int i = 0; i < profiles.Count; i++)
                        {
                            var p = profiles[i] as Dictionary<string, object>;
                            if (p == null) continue;
                            string id = Str(p, "id", "");
                            string label = Str(p, "label", id);
                            _cmbBrowserProfile.Items.Add(new ProfileItem { Id = id, Label = label });
                            if (id == profileSetting) selIdx = _cmbBrowserProfile.Items.Count - 1;
                        }
                        if (_cmbBrowserProfile.Items.Count > 0) _cmbBrowserProfile.SelectedIndex = selIdx;
                        _cmbBrowserProfile.EndUpdate();
                    }
                    finally { _loadingProfile = false; }
                }
            }

            var trainer = Dict(data, "trainer");
            var st = Dict(data, "stats");
            string nick = Str(trainer, "nick", "-");
            long gold = NumLong(trainer, "gold");
            int level = NumInt(trainer, "level");
            int uptimeSec = NumInt(st, "uptimeSec");
            int pongs = NumInt(st, "pongs");
            bool eco = Bool(trainer, "economyActive");

            _lblTrainerLine.Text = string.Format(
                "Conta {0}  ·  {1} (Nv {2})  ·  {3:N0} gold  ·  {4}  ·  {5} pings",
                _account, nick, level, gold, FormatUptime(uptimeSec), pongs
            );
            string lastError = Str(data, "lastError", "");
            if (!string.IsNullOrEmpty(lastError) && status != "connected" && status != "bridge")
                _lblTrainerLine.Text = "Conta " + _account + "  ·  " + lastError;

            var poke = Dict(data, "activePokemon");
            if (poke != null)
            {
                bool isShiny = Bool(poke, "shiny");
                string pName = Str(poke, "name", "-");
                int pLv = NumInt(poke, "level");
                int hp = NumInt(poke, "hp");
                int maxHp = Math.Max(1, NumInt(poke, "maxHp"));
                int hpPct = NumInt(poke, "hpPercent");
                int speciesId = NumInt(poke, "speciesId");
                _lblActivePoke.Text = (isShiny ? "★ " : "") + pName + " Nv " + pLv;
                _hpBar.SetHp(hpPct, string.Format("{0:N0} / {1:N0} HP ({2}%)", hp, maxHp, hpPct));
                LoadPokemonSpriteAsync(speciesId, isShiny);
            }
            else
            {
                _lblActivePoke.Text = "Aguardando Pokémon";
                _hpBar.SetHp(0, "0 / 0 HP");
            }

            string huntName = Str(trainer, "huntName", "-");
            string huntSlug = Str(trainer, "huntSlug", "");
            bool noCentro = Bool(trainer, "noCentro");
            var guide = Dict(data, "huntGuide");
            string guideSlug = Str(guide, "slug", "");
            string guideNote = Str(guide, "note", "");
            string guideMode = Str(Dict(data, "config"), "huntGuideMode", "off");
            string huntLine = string.Format("Hunt atual: {0}{1}  ·  Economia {2}", huntName, noCentro ? " (Centro)" : "", eco ? "ativa" : "inativa");
            if (guideMode != "off" && !string.IsNullOrEmpty(guideNote))
            {
                huntLine += "  ·  /hunt: " + guideNote;
            }
            _lblHuntInfo.Text = huntLine;
            if (guideMode == "notify" && !Bool(guide, "sameHunt") && !string.IsNullOrEmpty(guideSlug))
            {
                string alert = Str(guide, "metric", "") + "/" + guideSlug;
                if (_lastHuntGuideAlert != alert)
                {
                    _lastHuntGuideAlert = alert;
                    if (_trayIcon != null)
                        _trayIcon.ShowBalloonTip(4000, "Melhor hunt · Conta " + _account,
                            Str(guide, "note", guideSlug), ToolTipIcon.Info);
                }
            }
            else if (guideMode != "notify" || Bool(guide, "sameHunt"))
            {
                _lastHuntGuideAlert = "";
            }

            var hunts = List(data, "hunts");
            if (hunts != null)
            {
                string sig = hunts.Count + ":" + huntSlug;
                if (sig != _lastHuntSignature && !_cmbHunts.DroppedDown)
                {
                    _lastHuntSignature = sig;
                    _cmbHunts.BeginUpdate();
                    _cmbHunts.Items.Clear();
                    int selIdx = -1;
                    for (int i = 0; i < hunts.Count; i++)
                    {
                        var h = hunts[i] as Dictionary<string, object>;
                        if (h == null) continue;
                        string s = Str(h, "slug", "");
                        string n = Str(h, "nome", s);
                        int lv = NumInt(h, "nivel");
                        _cmbHunts.Items.Add(new HuntItem { Slug = s, Label = n + " (Nv " + lv + ")" });
                        if (s == huntSlug) selIdx = _cmbHunts.Items.Count - 1;
                    }
                    if (selIdx >= 0) _cmbHunts.SelectedIndex = selIdx;
                    _cmbHunts.EndUpdate();
                }
            }

            _kpiKills.LblValue.Text = string.Format("{0:N0}", NumLong(st, "kills"));
            _kpiKills.LblSub.Text = string.Format("{0}/min", Str(st, "killsPerMin", "0"));
            _kpiXp.LblValue.Text = string.Format("{0:N0}", NumLong(st, "xpGained"));
            _kpiXp.LblSub.Text = string.Format("{0:N0}/h", NumLong(st, "xpPerHour"));
            _kpiGold.LblValue.Text = string.Format("{0:N0}", NumLong(st, "goldGained"));
            _kpiGold.LblSub.Text = string.Format("{0:N0}/h", NumLong(st, "goldPerHour"));
            _kpiCaps.LblValue.Text = string.Format("{0:N0}", NumLong(st, "captures"));
            _kpiCaps.LblSub.Text = string.Format("{0} shinies · {1:N0} bolas", NumLong(st, "shiniesCaptured"), NumLong(st, "ballsThrown"));

            var inv = Dict(data, "inventory");
            var balls = Dict(inv, "balls");
            var items = Dict(inv, "items");
            _invPoke.Text = NumLong(balls, "1").ToString("N0");
            _invGreat.Text = NumLong(balls, "2").ToString("N0");
            _invSuper.Text = NumLong(balls, "3").ToString("N0");
            _invUltra.Text = NumLong(balls, "4").ToString("N0");
            _invBeast.Text = NumLong(balls, "5").ToString("N0");
            _invPotion.Text = NumLong(items, "200").ToString("N0");
            _invRevive.Text = NumLong(items, "205").ToString("N0");

            var lives = Dict(data, "lives");
            if (lives != null)
            {
                bool lvOn = Bool(lives, "enabled");
                string lvReward = Str(lives, "rewardType", "xp");
                bool hasTw = Bool(lives, "hasTwitchToken");
                bool hasKk = Bool(lives, "hasKickToken");
                long lvMin = NumLong(lives, "minutesWatched");
                long lvBaus = NumLong(lives, "chestsClaimed");
                long lvResg = NumLong(lives, "rewardsRedeemed");
                string loginProg = Str(data, "loginInProgress", "");
                _currentLoginInProgress = loginProg;

                _btnLoginTwitch.Enabled = string.IsNullOrEmpty(loginProg) || loginProg == "twitch";
                _btnLoginKick.Enabled = string.IsNullOrEmpty(loginProg) || loginProg == "kick";
                _btnLoginPokeIdle.Enabled = string.IsNullOrEmpty(loginProg) || loginProg == "pokeidle";

                bool gameConnected = status == "connected" || status == "bridge";
                _pokeLoginState.Text = "PokeIdle  ·  " + (loginProg == "pokeidle" ? "Aguardando login no navegador…" : (gameConnected ? nick : "Conta " + _account));
                _twitchLoginState.Text = "Twitch  ·  " + (loginProg == "twitch" ? "Faça login no Chrome e feche a janela…" : (hasTw ? "Conectada" : "Desconectada"));
                _kickLoginState.Text = "Kick  ·  " + (loginProg == "kick" ? "Faça login no Chrome e feche a janela…" : (hasKk ? "Conectada" : "Desconectada"));
                _btnLoginTwitch.Text = loginProg == "twitch" ? "Cancelar login" : (hasTw ? "Reconectar Twitch" : "Conectar Twitch");
                _btnLoginKick.Text = loginProg == "kick" ? "Cancelar login" : (hasKk ? "Reconectar Kick" : "Conectar Kick");
                _btnLoginPokeIdle.Text = loginProg == "pokeidle" ? "Cancelar login" : (gameConnected ? "Trocar conta" : "Logar PokeIdle");

                _lblLivesHead.Text = string.Format(
                    "{0}  ·  {1} min assistidos  ·  {2} baús +50  ·  {3} resgates",
                    lvOn ? lvReward.ToUpperInvariant() : "Coleta automática desativada", lvMin, lvBaus, lvResg
                );
                _lblLivesTw.Text = "Twitch: " + (hasTw ? FormatLiveChannels(Dict(lives, "twitch")) : "desconectada");
                _lblLivesKk.Text = "Kick: " + (hasKk ? FormatLiveChannels(Dict(lives, "kick")) : "desconectada");
            }

            var cfg = Dict(data, "config");
            if (!_configDirty && !_savingConfig && cfg != null)
            {
                _chkCaidos.SetCheckedQuiet(Bool(cfg, "caidosEnabled"));
                _chkEconomy.SetCheckedQuiet(Str(cfg, "economyMode", "auto") == "on");
                _chkEconomyPingOnly.SetCheckedQuiet(Bool(cfg, "economyPingOnly"));
                _chkStandby.SetCheckedQuiet(Bool(cfg, "standbyOn4001"));
                _chkRestock.SetCheckedQuiet(Bool(cfg, "restockEnabled"));
                _chkPass.SetCheckedQuiet(Bool(cfg, "dailyPassEnabled"));
                _chkPrey.SetCheckedQuiet(Bool(cfg, "preyEnabled"));
                _chkNativeHeal.SetCheckedQuiet(Bool(cfg, "ensureNativeAutoHeal"));
                _chkLives.SetCheckedQuiet(Bool(cfg, "liveEnabled"));

                _loadingConfig = true;
                try
                {
                    SelectComboString(_cmbBallNormal, Str(cfg, "preferredBall", "auto"));
                    SelectComboString(_cmbBallShiny, Str(cfg, "shinyBall", "best"));
                    SelectComboString(_cmbLiveReward, Str(cfg, "liveRewardType", "xp"));
                _cmbGuideMode.SelectedIndex = Math.Max(0, Array.IndexOf(GuideModes, Str(cfg, "huntGuideMode", "off")));
                _cmbGuideMetric.SelectedIndex = Math.Max(0, Array.IndexOf(GuideMetrics, Str(cfg, "huntGuideMetric", "xp")));
                }
                finally { _loadingConfig = false; }

                if (cfg.ContainsKey("liveMaxTwitchSlots")) _numLiveTwitchSlots.SetValueQuiet(NumLong(cfg, "liveMaxTwitchSlots"));
                if (cfg.ContainsKey("liveMaxKickSlots")) _numLiveKickSlots.SetValueQuiet(NumLong(cfg, "liveMaxKickSlots"));
                _numTargetBalls.SetValueQuiet(NumLong(cfg, "targetBalls"));
                _numTargetPotions.SetValueQuiet(NumLong(cfg, "targetPotions"));
                _numTargetRevives.SetValueQuiet(Bool(cfg, "restockRevive") ? NumLong(cfg, "targetRevives") : 0);
                _numReserveGold.SetValueQuiet(NumLong(cfg, "minGoldReserve"));
            }

            var logList = List(data, "logs");
            if (logList != null && logList.Count > 0)
            {
                var last = logList[logList.Count - 1] as Dictionary<string, object>;
                int topId = last != null ? NumInt(last, "id") : 0;
                if (topId != _lastLogId)
                {
                    _lastLogId = topId;
                    RenderColoredLogs(logList);
                }
            }
        }

        private void RenderColoredLogs(ArrayList logList)
        {
            _rtbLogs.SuspendLayout();
            try
            {
                _rtbLogs.Clear();
                foreach (object item in logList)
                {
                    var l = item as Dictionary<string, object>;
                    if (l == null) continue;
                    string time = Str(l, "time", "--:--:--");
                    string kind = Str(l, "kind", "info");
                    string text = Str(l, "text", "");

                    _rtbLogs.SelectionColor = Theme.TextDim;
                    _rtbLogs.AppendText("[" + time + "] ");

                    Color msgColor = Theme.TextPrimary;
                    if (kind == "ok") msgColor = Theme.GreenBright;
                    else if (kind == "shiny") msgColor = Color.FromArgb(250, 204, 21);
                    else if (kind == "catch") msgColor = Color.FromArgb(196, 181, 253);
                    else if (kind == "reward") msgColor = Color.FromArgb(251, 146, 60);
                    else if (kind == "shop" || kind == "prey") msgColor = Color.FromArgb(56, 189, 248);
                    else if (kind == "warn") msgColor = Theme.Amber;
                    else if (kind == "error") msgColor = Color.FromArgb(248, 113, 113);

                    _rtbLogs.SelectionColor = msgColor;
                    _rtbLogs.AppendText(text + Environment.NewLine);
                }
                _rtbLogs.SelectionStart = _rtbLogs.TextLength;
                _rtbLogs.ScrollToCaret();
            }
            finally
            {
                _rtbLogs.ResumeLayout();
            }
        }

        private void ApplyStatusBadge(string status)
        {
            if (status == "connected")
            {
                _statusPill.SetStatus("FARMANDO", Theme.GreenBright, Color.FromArgb(15, 48, 38));
            }
            else if (status == "bridge")
            {
                _statusPill.SetStatus("ACOPLADO · ON", Color.FromArgb(45, 212, 191), Color.FromArgb(14, 48, 52));
            }
            else if (status == "standby")
            {
                _statusPill.SetStatus("STANDBY", Theme.Amber, Color.FromArgb(52, 36, 14));
            }
            else if (status == "paused")
            {
                _statusPill.SetStatus("PAUSADO", Theme.TextMuted, Color.FromArgb(30, 41, 59));
            }
            else if (status == "connecting")
            {
                _statusPill.SetStatus("CONECTANDO", Theme.BlueLight, Color.FromArgb(20, 38, 72));
            }
            else if (status == "error")
            {
                _statusPill.SetStatus("ERRO", Theme.Red, Color.FromArgb(56, 20, 28));
            }
            else
            {
                _statusPill.SetStatus("OFFLINE", Theme.TextDim, Color.FromArgb(25, 33, 48));
            }
        }

        private static void SelectComboString(ComboBox cmb, string val)
        {
            int idx = cmb.Items.IndexOf(val);
            if (idx >= 0 && cmb.SelectedIndex != idx) cmb.SelectedIndex = idx;
        }

        private void OnMainFormClosing(object sender, FormClosingEventArgs e)
        {
            _isClosing = true;
            if (_pollTimer != null)
            {
                _pollTimer.Dispose();
                _pollTimer = null;
            }
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                _trayIcon = null;
            }

            if (_ownsNodeProcess)
            {
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(BaseUrl + "/api/action");
                    req.Method = "POST";
                    req.Proxy = null;
                    req.Timeout = 1500;
                    req.ReadWriteTimeout = 1500;
                    req.ContentType = "application/json";
                    req.Headers["X-Nexo-Token"] = _apiToken;
                    byte[] bytes = Encoding.UTF8.GetBytes("{\"action\":\"shutdown\"}");
                    req.ContentLength = bytes.Length;
                    using (Stream s = req.GetRequestStream())
                    {
                        s.Write(bytes, 0, bytes.Length);
                    }
                    using (WebResponse resp = req.GetResponse()) { }
                }
                catch { }

                if (_nodeProcess != null)
                {
                    try
                    {
                        if (!_nodeProcess.HasExited && !_nodeProcess.WaitForExit(1200))
                        {
                            _nodeProcess.Kill();
                        }
                    }
                    catch { }
                    _nodeProcess.Dispose();
                    _nodeProcess = null;
                }
            }
        }

        // Dados de execução ficam fora da pasta do app (que costuma estar no OneDrive): %LOCALAPPDATA%\Nexo PokeBot.
        // Espelha src/headless/data-dir.mjs; NEXO_DATA_DIR sobrescreve.
        internal static string DataRoot()
        {
            string forced = Environment.GetEnvironmentVariable("NEXO_DATA_DIR");
            if (!string.IsNullOrWhiteSpace(forced)) return Path.GetFullPath(forced.Trim());
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nexo PokeBot");
        }

        private static string AccountDir(string baseRoot, int account)
        {
            return account == 1 ? baseRoot : Path.Combine(baseRoot, ".pokebot-accounts", account.ToString());
        }

        // Antes da primeira migração (feita pelo Node ao abrir) o item ainda está na pasta antiga do app.
        private static string ResolveDataPath(string projectRoot, int account, string name, bool isDirectory)
        {
            string current = Path.Combine(AccountDir(DataRoot(), account), name);
            bool exists = isDirectory ? Directory.Exists(current) : File.Exists(current);
            if (exists) return current;
            string legacy = Path.Combine(AccountDir(projectRoot, account), name);
            bool legacyExists = isDirectory ? Directory.Exists(legacy) : File.Exists(legacy);
            return legacyExists ? legacy : current;
        }

        private static string BrowserProfileDir(string projectRoot, int account)
        {
            return ResolveDataPath(projectRoot, account, ".pokebot-browser-profile", true);
        }

        private static string ReadConfiguredBrowserProfile(string projectRoot, int account)
        {
            try
            {
                string cfgPath = ResolveDataPath(projectRoot, account, ".pokebot-headless-config.json", false);
                if (!File.Exists(cfgPath)) return "";
                var js = new JavaScriptSerializer();
                var cfg = js.Deserialize<Dictionary<string, object>>(File.ReadAllText(cfgPath, Encoding.UTF8));
                return Str(cfg, "browserProfile", "");
            }
            catch { return ""; }
        }

        internal static bool TryLaunchEcoDaemon()
        {
            string root = FindProjectRoot();
            string nodeExe = FindNodeExe();
            if (string.IsNullOrEmpty(root) || string.IsNullOrEmpty(nodeExe)) return false;
            string daemonScript = Path.Combine(root, "src", "headless", "multi-daemon.mjs");
            if (!File.Exists(daemonScript)) return false;
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + daemonScript + "\"",
                    WorkingDirectory = root,
                    UseShellExecute = true,
                });
                return true;
            }
            catch
            {
                return false;
            }
        }

        internal static bool TryRunSelfUpdate(out string failureReason)
        {
            failureReason = null;
            string root = FindProjectRoot();
            if (string.IsNullOrEmpty(root))
            {
                failureReason = "Pasta do Nexo PokeBot não encontrada para atualizar.";
                return false;
            }
            string updaterScript = Path.Combine(root, "src", "desktop", "updater.mjs");
            if (!File.Exists(updaterScript))
            {
                failureReason = "Módulo de atualização não encontrado em:\n" + updaterScript;
                return false;
            }
            string electronDist = Path.Combine(root, "node_modules", "electron", "dist");
            string brandedExe = Path.Combine(electronDist, "Nexo PokeBot.exe");
            string fallbackExe = Path.Combine(electronDist, "electron.exe");
            string runtimeExe = File.Exists(brandedExe) ? brandedExe : (File.Exists(fallbackExe) ? fallbackExe : FindNodeExe());
            bool asNode = runtimeExe.Equals(brandedExe, StringComparison.OrdinalIgnoreCase) ||
                          runtimeExe.Equals(fallbackExe, StringComparison.OrdinalIgnoreCase);
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = runtimeExe,
                    Arguments = "\"" + updaterScript + "\" --apply",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                };
                if (asNode) psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
                Process.Start(psi);
                return true;
            }
            catch (Exception ex)
            {
                failureReason = "Não foi possível iniciar o atualizador:\n" + ex.Message;
                return false;
            }
        }

        internal static string LastHubRoot;
        internal static Process LastHubProcess;

        internal static bool TryLaunchElectronHub(out string failureReason)
        {
            failureReason = null;
            string root = FindProjectRoot();
            if (string.IsNullOrEmpty(root))
            {
                failureReason =
                    "Pasta do projeto não encontrada.\n\n" +
                    "Extraia TODO o conteúdo do arquivo ZIP para uma pasta antes de abrir o Nexo PokeBot.exe " +
                    "(não abra só o .exe isolado nem direto de dentro do ZIP).";
                return false;
            }
            string mainScript = Path.Combine(root, "src", "electron", "main.mjs");
            if (!File.Exists(mainScript))
            {
                failureReason =
                    "Arquivos do Nexo PokeBot não encontrados em:\n" + mainScript +
                    "\n\nExtraia a pasta completa do pacote mais recente.";
                return false;
            }
            string electronDist = Path.Combine(root, "node_modules", "electron", "dist");
            string brandedExe = Path.Combine(electronDist, "Nexo PokeBot.exe");
            string fallbackExe = Path.Combine(electronDist, "electron.exe");
            EnsureBrandedRuntimeUpToDate(root, electronDist, brandedExe, fallbackExe);
            string electronExe = File.Exists(brandedExe) ? brandedExe : fallbackExe;
            if (!File.Exists(electronExe))
            {
                failureReason =
                    "Faltam arquivos do programa. O antivírus pode ter removido ou o ZIP não foi extraído por inteiro.\n\n" +
                    "Baixe de novo em github.com/felipegakkeku/nexo-pokebot/releases. Suas contas e sessões ficam preservadas.\n\n" + brandedExe;
                return false;
            }
            try
            {
                LastHubRoot = root;
                LastHubProcess = Process.Start(new ProcessStartInfo
                {
                    FileName = electronExe,
                    Arguments = "\"" + mainScript + "\"",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                });
                return true;
            }
            catch (Exception ex)
            {
                failureReason = "Falha ao iniciar o Nexo PokeBot: " + ex.Message;
                return false;
            }
        }

        private static void EnsureBrandedRuntimeUpToDate(string root, string electronDist, string brandedExe, string fallbackExe)
        {
            try
            {
                string brandScript = Path.Combine(root, "src", "desktop", "brand-runtime.mjs");
                string reseditDir = Path.Combine(root, "node_modules", "resedit");
                if (!File.Exists(brandScript) || !Directory.Exists(reseditDir)) return;

                string stampPath = Path.Combine(electronDist, ".nexo-runtime-brand.json");
                string icoPath = Path.Combine(root, "assets", "nexo-pokebot.ico");
                string pkgPath = Path.Combine(root, "package.json");

                bool needsRefresh = !File.Exists(brandedExe) || !File.Exists(stampPath);
                if (!needsRefresh && File.Exists(icoPath))
                {
                    if (File.GetLastWriteTimeUtc(icoPath) > File.GetLastWriteTimeUtc(brandedExe))
                    {
                        needsRefresh = true;
                    }
                }
                if (!needsRefresh && File.Exists(pkgPath))
                {
                    string stampText = File.ReadAllText(stampPath, Encoding.UTF8);
                    string pkgText = File.ReadAllText(pkgPath, Encoding.UTF8);
                    var m = System.Text.RegularExpressions.Regex.Match(pkgText, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                    if (m.Success && stampText.IndexOf("\"appVersion\":\"" + m.Groups[1].Value + "\"", StringComparison.Ordinal) < 0)
                    {
                        needsRefresh = true;
                    }
                }
                if (!needsRefresh) return;

                string runner = File.Exists(fallbackExe) ? fallbackExe : FindNodeExe();
                if (string.IsNullOrEmpty(runner) || !File.Exists(runner)) return;
                bool asNode = runner.Equals(fallbackExe, StringComparison.OrdinalIgnoreCase);

                var psi = new ProcessStartInfo
                {
                    FileName = runner,
                    Arguments = "\"" + brandScript + "\"",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                if (asNode) psi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
                using (Process p = Process.Start(psi))
                {
                    if (p != null) p.WaitForExit(8000);
                }
            }
            catch
            {
                // Re-branding automatico e opcional; nunca bloqueia a abertura do app.
            }
        }

        internal static void OpenExtensions(int account)
        {
            string browser = FindChromiumBrowserExe();
            string root = FindProjectRoot();
            if (browser == null || root == null)
            {
                MessageBox.Show("Abra o PokeBot na pasta do projeto e verifique se Chrome ou Edge está instalado.");
                return;
            }
            string profile = BrowserProfileDir(root, account);
            string configuredProfile = ReadConfiguredBrowserProfile(root, account);
            string profileArgs;
            if (!string.IsNullOrEmpty(configuredProfile) && configuredProfile != "isolated")
            {
                profileArgs = "--profile-directory=\"" + configuredProfile + "\" ";
            }
            else if (account == 1 && configuredProfile != "isolated")
            {
                profileArgs = "";
            }
            else
            {
                profileArgs = "--user-data-dir=\"" + profile + "\" ";
            }
            string extensionsUrl = Path.GetFileName(browser).Equals("msedge.exe", StringComparison.OrdinalIgnoreCase)
                ? "edge://extensions" : "chrome://extensions";
            Process.Start(new ProcessStartInfo
            {
                FileName = browser,
                Arguments = profileArgs + "--no-first-run --no-default-browser-check --new-window " + extensionsUrl,
                UseShellExecute = false,
            });
        }

        internal static string FindProjectRoot()
        {
            var probes = new List<string>
            {
                AppDomain.CurrentDomain.BaseDirectory,
                Environment.CurrentDirectory
            };
            foreach (string start in probes)
            {
                if (string.IsNullOrEmpty(start)) continue;
                DirectoryInfo dir = new DirectoryInfo(start);
                for (int i = 0; i < 4 && dir != null; i++)
                {
                    if (File.Exists(Path.Combine(dir.FullName, "src", "headless", "gui-server.mjs")))
                    {
                        return dir.FullName;
                    }
                    dir = dir.Parent;
                }
            }
            return null;
        }

        private static string FindNodeExe()
        {
            string[] fixedCandidates = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe"),
            };
            foreach (string c in fixedCandidates)
            {
                if (File.Exists(c)) return c;
            }
            return "node.exe";
        }

        private static string FormatLiveChannels(Dictionary<string, object> map)
        {
            if (map == null || map.Count == 0) return "nenhuma live online";
            var parts = new List<string>();
            foreach (var kv in map)
            {
                var info = kv.Value as Dictionary<string, object>;
                if (info != null && info.ContainsKey("error") && info["error"] != null)
                {
                    parts.Add(kv.Key + " (" + Convert.ToString(info["error"]) + ")");
                    if (parts.Count >= 4) break;
                    continue;
                }
                bool live = info != null && Bool(info, "live");
                if (!live) continue;
                string bal = info != null && info.ContainsKey("balance") && info["balance"] != null
                    ? Convert.ToString(info["balance"])
                    : "?";
                parts.Add(kv.Key + " (ON · " + bal + ")");
                if (parts.Count >= 4) break;
            }
            return parts.Count > 0 ? string.Join("  |  ", parts.ToArray()) : "nenhuma live online";
        }

        private static string FormatUptime(int totalSec)
        {
            int h = totalSec / 3600;
            int m = (totalSec % 3600) / 60;
            int s = totalSec % 60;
            return string.Format("{0:00}:{1:00}:{2:00}", h, m, s);
        }

        private static Dictionary<string, object> Dict(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.ContainsKey(key)) return null;
            return obj[key] as Dictionary<string, object>;
        }

        private static ArrayList List(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.ContainsKey(key)) return null;
            return obj[key] as ArrayList;
        }

        private static string Str(Dictionary<string, object> obj, string key, string fallback)
        {
            if (obj == null || !obj.ContainsKey(key) || obj[key] == null) return fallback;
            return Convert.ToString(obj[key]);
        }

        private static int NumInt(Dictionary<string, object> obj, string key)
        {
            return (int)Math.Max(int.MinValue, Math.Min(int.MaxValue, NumLong(obj, key)));
        }

        private static long NumLong(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.ContainsKey(key) || obj[key] == null) return 0;
            try { return Convert.ToInt64(obj[key]); }
            catch { return 0; }
        }

        private static bool Bool(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.ContainsKey(key) || obj[key] == null) return false;
            try { return Convert.ToBoolean(obj[key]); }
            catch { return false; }
        }
    }

    /// <summary>
    /// Período de teste de uma versão recém-instalada. O apply-update.ps1 guarda a versão anterior em
    /// .pokebot-rollback\ e grava probation.json; o app grava .pokebot-boot-ok.json ('ready' e depois 'hub').
    /// Sem o 'hub', o launcher fecha o app, devolve os arquivos guardados e abre a versão anterior.
    /// </summary>
    internal static class BootGuard
    {
        public const string SignalFile = ".pokebot-boot-ok.json";
        public const string RollbackDir = ".pokebot-rollback";
        public const string NoticeFile = ".pokebot-update-rolledback.json";
        public const string ElectronDistSub = "node_modules\\electron\\dist";

        internal sealed class Probation
        {
            public string From = "";
            public string To = "";
            public long At;
            public readonly List<string> Dirs = new List<string>();
        }

        public static long NowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static Dictionary<string, object> ReadJson(string path)
        {
            try
            {
                if (!File.Exists(path)) return null;
                return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Encoding.UTF8));
            }
            catch { return null; }
        }

        private static string Str(Dictionary<string, object> o, string key)
        {
            if (o == null || !o.ContainsKey(key) || o[key] == null) return "";
            return Convert.ToString(o[key], System.Globalization.CultureInfo.InvariantCulture).Trim();
        }

        private static long Num(Dictionary<string, object> o, string key)
        {
            if (o == null || !o.ContainsKey(key) || o[key] == null) return 0;
            try { return Convert.ToInt64(o[key], System.Globalization.CultureInfo.InvariantCulture); }
            catch { return 0; }
        }

        public static Probation ReadProbation(string root)
        {
            if (string.IsNullOrEmpty(root)) return null;
            Dictionary<string, object> o = ReadJson(Path.Combine(Path.Combine(root, RollbackDir), "probation.json"));
            if (o == null) return null;
            Probation p = new Probation();
            p.From = Str(o, "from");
            p.To = Str(o, "to");
            p.At = Num(o, "at");
            object dirs;
            if (o.TryGetValue("dirs", out dirs) && dirs is IEnumerable && !(dirs is string))
            {
                foreach (object d in (IEnumerable)dirs)
                {
                    string sub = Convert.ToString(d);
                    // Só subpastas relativas da própria pasta do app
                    if (!string.IsNullOrEmpty(sub) && sub.IndexOf("..", StringComparison.Ordinal) < 0 && !Path.IsPathRooted(sub)) p.Dirs.Add(sub);
                }
            }
            // Teste velho (mais de 2 dias) não diz nada sobre este boot
            // (só se a versão nova já abriu: sem o sinal 'hub', a cópia ainda pode ser a única saída)
            if (p.At <= 0 || (NowMs() - p.At > 2L * 24 * 3600 * 1000 && ReadSignalStage(root, p.At) == "hub"))
            {
                Clear(root);
                return null;
            }
            return p;
        }

        /// <summary>Etapa do sinal de boot gravado depois de <paramref name="since"/> ('', 'ready' ou 'hub').</summary>
        public static string ReadSignalStage(string root, long since)
        {
            Dictionary<string, object> o = ReadJson(Path.Combine(root, SignalFile));
            if (o == null || Num(o, "at") < since - 2000) return "";
            return Str(o, "stage");
        }

        /// <summary>A versão nova abriu: apaga a cópia da anterior.</summary>
        public static void Clear(string root)
        {
            string rb = Path.Combine(root, RollbackDir);
            try { File.Delete(Path.Combine(rb, "probation.json")); } catch { }
            try { if (Directory.Exists(rb)) Directory.Delete(rb, true); } catch { }
        }

        private static void KillHub(string root)
        {
            string dist = Path.Combine(root, ElectronDistSub).TrimEnd('\\') + "\\";
            foreach (Process pr in Process.GetProcesses())
            {
                try
                {
                    string fn = pr.MainModule.FileName;
                    if (!string.IsNullOrEmpty(fn) && fn.StartsWith(dist, StringComparison.OrdinalIgnoreCase)) pr.Kill();
                }
                catch { }
                finally { pr.Dispose(); }
            }
        }

        private static int Robocopy(string src, string dst)
        {
            ProcessStartInfo si = new ProcessStartInfo
            {
                FileName = "robocopy.exe",
                Arguments = "\"" + src + "\" \"" + dst + "\" /MIR /R:5 /W:1 /NFL /NDL /NJH /NJS /NC /NS",
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using (Process p = Process.Start(si))
            {
                if (!p.WaitForExit(10 * 60 * 1000)) { try { p.Kill(); } catch { } return 16; }
                return p.ExitCode;
            }
        }

        private static string JsonEsc(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        /// <summary>Fecha o app, devolve os arquivos da versão anterior e deixa o aviso para o Hub.</summary>
        public static bool Rollback(string root, Probation p, out string error)
        {
            error = null;
            try
            {
                KillHub(root);
                Thread.Sleep(1500);
                string rb = Path.Combine(root, RollbackDir);
                foreach (string sub in p.Dirs)
                {
                    string src = Path.Combine(Path.Combine(rb, "files"), sub);
                    if (!Directory.Exists(src)) continue;
                    int code = Robocopy(src, Path.Combine(root, sub));
                    if (code >= 8)
                    {
                        error = "não deu para restaurar a pasta " + sub + " (robocopy " + code + ")";
                        return false;
                    }
                }
                string rootBak = Path.Combine(rb, "root");
                string self = Path.GetFileName(Application.ExecutablePath);
                if (Directory.Exists(rootBak))
                {
                    foreach (string f in Directory.GetFiles(rootBak))
                    {
                        string name = Path.GetFileName(f);
                        if (string.Equals(name, self, StringComparison.OrdinalIgnoreCase)) continue;
                        for (int attempt = 1; ; attempt++)
                        {
                            try { File.Copy(f, Path.Combine(root, name), true); break; }
                            catch
                            {
                                if (attempt >= 6) throw;
                                Thread.Sleep(600);
                            }
                        }
                    }
                }
                File.WriteAllText(
                    Path.Combine(root, NoticeFile),
                    "{\"from\":\"" + JsonEsc(p.From) + "\",\"to\":\"" + JsonEsc(p.To) + "\",\"at\":" + NowMs() + "}",
                    new UTF8Encoding(false));
                try { File.Delete(Path.Combine(root, SignalFile)); } catch { }
                Clear(root);
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }
    }

    /// <summary>Chamadas do Windows usadas só pelas janelas do launcher (DPI, cantos, ícone nítido, texto GDI).</summary>
    internal static class SplashNative
    {
        [StructLayout(LayoutKind.Sequential)] internal struct POINT { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] internal struct RECT { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(POINT pt, uint flags);
        [DllImport("shcore.dll")] private static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint dpiX, out uint dpiY);
        [DllImport("user32.dll")] private static extern bool SystemParametersInfo(uint action, uint param, ref int value, uint winIni);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, uint[] ids, uint count, uint flags);
        [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr icon);
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr CreateFont(int height, int width, int escapement, int orientation, int weight, uint italic, uint underline, uint strike, uint charset, uint outPrecision, uint clipPrecision, uint quality, uint pitch, string face);
        [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
        [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
        [DllImport("gdi32.dll")] private static extern int SetBkMode(IntPtr hdc, int mode);
        [DllImport("gdi32.dll")] private static extern int SetTextColor(IntPtr hdc, int color);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int DrawText(IntPtr hdc, string text, int count, ref RECT rect, uint format);

        private const uint DT_WORDBREAK = 0x10, DT_VCENTER = 0x4, DT_CENTER = 0x1, DT_SINGLELINE = 0x20, DT_CALCRECT = 0x400, DT_NOPREFIX = 0x800, DT_EDITCONTROL = 0x2000, DT_END_ELLIPSIS = 0x8000;

        /// <summary>
        /// O .exe não declara DPI e o Windows ampliava a janela como imagem (borrada) acima de 100%.
        /// Vale só para esta thread e as janelas criadas depois: o painel clássico (--legacy) não muda.
        /// </summary>
        public static void EnableSharpDpi()
        {
            try
            {
                if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero) SetThreadDpiAwarenessContext(new IntPtr(-3));
            }
            catch { }
        }

        public static float ScaleAt(Point p)
        {
            try
            {
                POINT pt; pt.X = p.X; pt.Y = p.Y;
                uint x, y;
                if (GetDpiForMonitor(MonitorFromPoint(pt, 2), 0, out x, out y) == 0 && x > 0) return x / 96f;
            }
            catch { }
            return 1f;
        }

        /// <summary>Opção "Efeitos de animação" do Windows.</summary>
        public static bool AnimationsOn()
        {
            int on = 1;
            try { if (!SystemParametersInfo(0x1042, 0, ref on, 0)) return true; }
            catch { return true; }
            return on != 0;
        }

        /// <summary>Cantos arredondados, sombra e borda pelo próprio Windows 11. Devolve false no Windows 10.</summary>
        public static bool RoundWithDwm(IntPtr hwnd, Color border)
        {
            try
            {
                int round = 2;
                if (DwmSetWindowAttribute(hwnd, 33, ref round, 4) != 0) return false;
                int bgr = border.R | (border.G << 8) | (border.B << 16);
                DwmSetWindowAttribute(hwnd, 34, ref bgr, 4);
                return true;
            }
            catch { return false; }
        }

        public static bool IsWindows11()
        {
            try
            {
                using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion"))
                {
                    int build;
                    return k != null && int.TryParse(Convert.ToString(k.GetValue("CurrentBuildNumber")), out build) && build >= 22000;
                }
            }
            catch { return false; }
        }

        /// <summary>Logo do Hub no maior quadro do ícone deste .exe (ExtractAssociatedIcon só entrega 32 px).</summary>
        public static Bitmap LoadLogo()
        {
            IntPtr[] h = new IntPtr[1];
            try
            {
                if (PrivateExtractIcons(Application.ExecutablePath, 0, 256, 256, h, new uint[1], 1, 0) == 0 || h[0] == IntPtr.Zero) return null;
                using (Icon ico = Icon.FromHandle(h[0])) return ico.ToBitmap();
            }
            catch { return null; }
            finally { if (h[0] != IntPtr.Zero) DestroyIcon(h[0]); }
        }

        /// <summary>Texto por GDI com altura em pixels reais: nítido e do mesmo tamanho em qualquer DPI.</summary>
        public static void Text(Graphics g, string text, int px, bool strong, Rectangle r, Color c, bool wrap, bool center)
        {
            uint fmt = DT_NOPREFIX | (wrap ? DT_WORDBREAK | DT_EDITCONTROL : DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS) | (center ? DT_CENTER : 0);
            Run(g, text, px, strong, ref r, c, fmt);
        }

        public static int WrappedHeight(Graphics g, string text, int px, bool strong, int width)
        {
            Rectangle r = new Rectangle(0, 0, width, 10);
            Run(g, text, px, strong, ref r, Color.White, DT_NOPREFIX | DT_WORDBREAK | DT_EDITCONTROL | DT_CALCRECT);
            return r.Height;
        }

        private static void Run(Graphics g, string text, int px, bool strong, ref Rectangle r, Color c, uint fmt)
        {
            if (string.IsNullOrEmpty(text)) { r.Height = 0; return; }
            IntPtr dc = g.GetHdc();
            IntPtr font = IntPtr.Zero, old = IntPtr.Zero;
            try
            {
                font = CreateFont(-px, 0, 0, 0, strong ? 600 : 400, 0, 0, 0, 1, 0, 0, 5, 0, strong ? "Segoe UI Semibold" : "Segoe UI");
                old = SelectObject(dc, font);
                SetBkMode(dc, 1);
                SetTextColor(dc, c.R | (c.G << 8) | (c.B << 16));
                RECT rc; rc.Left = r.Left; rc.Top = r.Top; rc.Right = r.Right; rc.Bottom = r.Bottom;
                DrawText(dc, text, text.Length, ref rc, fmt);
                r = Rectangle.FromLTRB(rc.Left, rc.Top, rc.Right, rc.Bottom);
            }
            finally
            {
                if (old != IntPtr.Zero) SelectObject(dc, old);
                if (font != IntPtr.Zero) DeleteObject(font);
                g.ReleaseHdc(dc);
            }
        }
    }

    /// <summary>Superfícies do launcher: os mesmos temas do Hub (styles.css), lidos da preferência salva.</summary>
    internal sealed class SplashPalette
    {
        public Color Bg, Deep, Card, Border, BorderHi, Text, Muted, Tint;

        // tema: --bg, --bg-deep, --card, --border, --border-hi, --text, --muted, --frame-tint
        private static readonly string[][] Themes =
        {
            new[] { "marinho", "07131b", "040b10", "0c1e27", "1b4651", "255a68", "f1f5f9", "94a3b8", "4b9fc9" },
            new[] { "grafite", "0b0d10", "060709", "151719", "394047", "4b545d", "f1f5f9", "a1a1aa", "b7c0c7" },
            new[] { "oled", "000000", "000000", "050505", "242424", "38383d", "f1f5f9", "a1a1aa", "e4e4e7" },
            new[] { "contraste", "000000", "000000", "0d0d0d", "69717d", "8791a0", "ffffff", "d4d8e0", "ffe14a" },
            new[] { "indigo", "0a0717", "05040d", "151027", "473365", "5c4382", "f1f5f9", "a5a8c8", "b58aff" },
            new[] { "floresta", "08100a", "040905", "111b11", "344a31", "446240", "f1f5f9", "9fb8ab", "a3c85a" },
            new[] { "cobre", "100b09", "090605", "1b1411", "583a2c", "734c3a", "fff5ef", "c3aaa1", "d1824e" },
            new[] { "meia-noite", "060915", "03050c", "101628", "35415d", "46577c", "f3f6ff", "98a7ce", "a6b5d8" },
            new[] { "vulcao", "100708", "090404", "201012", "693127", "873f33", "fff2ee", "c8a69f", "f06a36" },
            new[] { "abissal", "020a0a", "010606", "071615", "18534b", "216e64", "ecfaf9", "94b9bf", "49c4a5" },
            new[] { "eclipse", "0d0711", "07040a", "19101c", "4e304f", "663f67", "fff1fb", "c1a1be", "d67c94" },
        };

        private static Color Hex(string h) { return Color.FromArgb(unchecked((int)0xff000000) | Convert.ToInt32(h, 16)); }

        public static SplashPalette Load()
        {
            string[] t = Themes[0];
            try
            {
                string prefs = File.ReadAllText(Path.Combine(PokeBotMainForm.DataRoot(), ".pokebot-ui-prefs.json"), Encoding.UTF8);
                var m = System.Text.RegularExpressions.Regex.Match(prefs, "\"theme\"\\s*:\\s*\"([^\"]+)\"");
                foreach (string[] k in Themes) if (m.Success && k[0] == m.Groups[1].Value) t = k;
            }
            catch { }
            return new SplashPalette
            {
                Bg = Hex(t[1]), Deep = Hex(t[2]), Card = Hex(t[3]), Border = Hex(t[4]),
                BorderHi = Hex(t[5]), Text = Hex(t[6]), Muted = Hex(t[7]), Tint = Hex(t[8]),
            };
        }
    }

    /// <summary>GIF de um shiny já decodificado: um bitmap por quadro, com contorno dourado de 1 pixel.</summary>
    internal sealed class ShinySprite : IDisposable
    {
        private readonly Bitmap[] frames;
        private readonly int[] ends; // fim de cada quadro, em ms acumulados
        private bool facesRight;
        public readonly int Width, Height;

        private ShinySprite(Bitmap[] frames, int[] ends)
        {
            this.frames = frames;
            this.ends = ends;
            Width = frames[0].Width;
            Height = frames[0].Height;
        }

        public Bitmap At(double seconds)
        {
            int ms = (int)((long)(seconds * 1000) % ends[ends.Length - 1]);
            int i = 0;
            while (i < ends.Length - 1 && ms >= ends[i]) i++;
            return frames[i];
        }

        /// <summary>Os sprites da lista olham para a esquerda; vira todos os quadros quando preciso.</summary>
        public void Face(bool right)
        {
            if (facesRight == right) return;
            foreach (Bitmap b in frames) b.RotateFlip(RotateFlipType.RotateNoneFlipX);
            facesRight = right;
        }

        public void Dispose() { foreach (Bitmap b in frames) if (b != null) b.Dispose(); }

        /// <summary>Devolve null se os bytes não forem um GIF que abre por inteiro.</summary>
        public static ShinySprite Decode(byte[] data)
        {
            if (data == null || data.Length < 32 || data[0] != 'G' || data[1] != 'I' || data[2] != 'F' || data[3] != '8') return null;
            Bitmap[] made = null;
            try
            {
                using (var ms = new MemoryStream(data))
                using (Image gif = Image.FromStream(ms))
                {
                    if (!gif.RawFormat.Equals(System.Drawing.Imaging.ImageFormat.Gif) || gif.Width > 256 || gif.Height > 256) return null;
                    var time = new System.Drawing.Imaging.FrameDimension(gif.FrameDimensionsList[0]);
                    int count = Math.Min(200, gif.GetFrameCount(time));
                    byte[] delays = Array.IndexOf(gif.PropertyIdList, 0x5100) >= 0 ? gif.GetPropertyItem(0x5100).Value : new byte[0];
                    made = new Bitmap[count];
                    int[] ends = new int[count];
                    for (int i = 0, sum = 0; i < count; i++)
                    {
                        gif.SelectActiveFrame(time, i);
                        made[i] = Outline(gif);
                        int d = i * 4 + 4 <= delays.Length ? BitConverter.ToInt32(delays, i * 4) * 10 : 0;
                        ends[i] = sum += d < 20 || d > 5000 ? 100 : d;
                    }
                    return new ShinySprite(made, ends);
                }
            }
            catch
            {
                if (made != null) foreach (Bitmap b in made) if (b != null) b.Dispose();
                return null;
            }
        }

        // Contorno claro: Charizard, Umbreon e Rayquaza shiny são quase pretos e sumiriam no fundo escuro
        private static Bitmap Outline(Image frame)
        {
            int w = frame.Width + 2, h = frame.Height + 2;
            using (var raw = new Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(raw))
                {
                    g.InterpolationMode = InterpolationMode.NearestNeighbor;
                    g.PixelOffsetMode = PixelOffsetMode.Half;
                    g.DrawImage(frame, new Rectangle(1, 1, w - 2, h - 2), 0, 0, w - 2, h - 2, GraphicsUnit.Pixel);
                }
                var all = new Rectangle(0, 0, w, h);
                var bits = raw.LockBits(all, System.Drawing.Imaging.ImageLockMode.ReadWrite, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
                int[] src = new int[w * h];
                Marshal.Copy(bits.Scan0, src, 0, src.Length);
                int[] dst = (int[])src.Clone();
                int rim = Color.FromArgb(150, 250, 204, 21).ToArgb();
                for (int y = 0; y < h; y++)
                    for (int x = 0; x < w; x++)
                    {
                        int i = y * w + x;
                        if (Solid(src[i])) continue;
                        if ((x > 0 && Solid(src[i - 1])) || (x < w - 1 && Solid(src[i + 1])) || (y > 0 && Solid(src[i - w])) || (y < h - 1 && Solid(src[i + w]))) dst[i] = rim;
                    }
                Marshal.Copy(dst, 0, bits.Scan0, dst.Length);
                raw.UnlockBits(bits);
                return raw.Clone(all, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            }
        }

        private static bool Solid(int argb) { return ((argb >> 24) & 0xff) > 127; }
    }

    /// <summary>
    /// Sprites shiny do launcher, da mesma fonte que o app usa. Baixa uma vez em segundo plano, guarda na pasta
    /// de dados e nunca segura a abertura: sem rede e sem cache, a janela desenha só as estrelas.
    /// </summary>
    internal static class ShinySprites
    {
        private const string Source = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/shiny/";
        private const int MaxBytes = 512 * 1024;
        private const int TimeoutMs = 4000;

        // Charizard, Gyarados, Gengar, Umbreon, Rayquaza, Metagross, Lucario, Ho-Oh
        private static readonly int[] Heroes = { 6, 130, 94, 197, 384, 376, 448, 250 };
        // Na barra só entram os baixos o bastante para a faixa: Gengar, Umbreon, Metagross, Lucario
        private static readonly int[] Runners = { 94, 197, 376, 448 };
        private static int heroId, runnerId; // um par por abertura; a janela de erro repete o mesmo

        static ShinySprites()
        {
            var rnd = new Random();
            heroId = Heroes[rnd.Next(Heroes.Length)];
            do runnerId = Runners[rnd.Next(Runners.Length)]; while (runnerId == heroId);
        }

        /// <summary>Bloqueia (rede e disco): chamar só em thread de fundo. Devolve null se não houver sprite nenhum.</summary>
        public static ShinySprite Load(bool runner)
        {
            try
            {
                int id = runner ? runnerId : heroId, other = runner ? heroId : runnerId;
                string dir = Path.Combine(PokeBotMainForm.DataRoot(), "launcher-sprites");
                ShinySprite s = FromCache(dir, id) ?? FromNet(dir, id);
                // Sem rede: serve qualquer outro shiny da lista que já esteja guardado
                foreach (int alt in runner ? Runners : Heroes) if (s == null && alt != id && alt != other) s = FromCache(dir, alt);
                return s;
            }
            catch { return null; }
        }

        private static ShinySprite FromCache(string dir, int id)
        {
            string file = Path.Combine(dir, id + ".gif");
            try
            {
                var fi = new FileInfo(file);
                if (!fi.Exists) return null;
                ShinySprite s = fi.Length <= MaxBytes ? ShinySprite.Decode(File.ReadAllBytes(file)) : null;
                if (s == null) File.Delete(file); // corrompido: baixa de novo
                return s;
            }
            catch { return null; }
        }

        private static ShinySprite FromNet(string dir, int id)
        {
            byte[] data = Download(Source + id + ".gif");
            ShinySprite s = ShinySprite.Decode(data);
            if (s == null) return null;
            string tmp = Path.Combine(dir, id + "." + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                Directory.CreateDirectory(dir);
                File.WriteAllBytes(tmp, data);
                File.Move(tmp, Path.Combine(dir, id + ".gif"));
            }
            catch { try { File.Delete(tmp); } catch { } }
            return s;
        }

        private static byte[] Download(string url)
        {
            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; // TLS 1.2
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Timeout = req.ReadWriteTimeout = TimeoutMs;
                req.AllowAutoRedirect = false;
                req.UserAgent = "NexoPokeBot";
                // Timeout cobre só a conexão e cada leitura; o relógio abaixo limita o total
                using (new System.Threading.Timer(delegate { try { req.Abort(); } catch { } }, null, TimeoutMs, Timeout.Infinite))
                using (var res = (HttpWebResponse)req.GetResponse())
                using (Stream s = res.GetResponseStream())
                using (var ms = new MemoryStream())
                {
                    if (res.StatusCode != HttpStatusCode.OK || res.ContentLength > MaxBytes) return null;
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = s.Read(buf, 0, buf.Length)) > 0)
                    {
                        if (ms.Length + n > MaxBytes) { req.Abort(); return null; }
                        ms.Write(buf, 0, n);
                    }
                    return res.ContentLength >= 0 && ms.Length != res.ContentLength ? null : ms.ToArray();
                }
            }
            catch { return null; }
        }
    }

    internal enum SplashState { Open, Update, Rollback, Error }

    /// <summary>
    /// Base visual das janelas do launcher. O que não se mexe fica num bitmap pronto; a animação desenha por cima o
    /// shiny do cabeçalho, as estrelas e a barra. Medidas em pixels de 96 DPI, multiplicadas pela escala do monitor.
    /// </summary>
    internal class SplashWindow : Form
    {
        protected const int BaseWidth = 640, Pad = 28, TextLeft = 72, TextWidthBase = 312;
        private const int HeroHeight = 204, BrandTop = 28, StatusTop = 118, LaneHeight = 76, BarSpace = 20;
        private const double DashSeconds = 0.7;
        private static readonly System.Drawing.Text.PrivateFontCollection PixelFonts = LoadPixelFont();
        private static readonly Color Gold = Color.FromArgb(250, 204, 21), GoldHi = Color.FromArgb(255, 247, 194), GoldDeep = Color.FromArgb(202, 138, 4); // --shiny, -hi, -deep
        private static double lastTip; // a janela de erro para o corredor onde a barra estava

        protected readonly SplashPalette Pal = SplashPalette.Load();
        protected float Ui = 1f;
        private readonly bool motion = SplashNative.AnimationsOn();
        private readonly bool win11 = SplashNative.IsWindows11();
        private readonly Bitmap logo = SplashNative.LoadLogo();
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly System.Windows.Forms.Timer anim;
        private Bitmap still;
        private string version = "", headline = "", detail = "";
        protected SplashState State = SplashState.Open;

        // Barra por etapas que o launcher conhece: a ponta só anda quando uma etapa termina de verdade
        private int steps = 3;
        private double tipFrom, tipTo, tipSince, finishAt = -1;

        private ShinySprite hero, runner;
        private double heroAt = -1;
        private bool loading;
        private const double StarAfter = 0.35; // sem sprite até aqui (baixando ou sem rede), a estrela de shiny ocupa o lugar

        protected SplashWindow(string version)
        {
            this.version = version ?? "";
            SplashNative.EnableSharpDpi();
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = Pal.Bg;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.Opaque, true);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            Ui = SplashNative.ScaleAt(Cursor.Position);
            anim = new System.Windows.Forms.Timer { Interval = 33 };
            anim.Tick += delegate { Invalidate(HeroArea()); Invalidate(LaneArea()); };
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                if (!win11) cp.ClassStyle |= 0x20000; // CS_DROPSHADOW: no Windows 11 a sombra vem com os cantos do DWM
                return cp;
            }
        }

        protected int S(double v) { return (int)Math.Round(v * Ui); }
        protected Rectangle R(double x, double y, double w, double h) { return new Rectangle(S(x), S(y), S(w), S(h)); }

        /// <summary>Parado: erro ou "Efeitos de animação" desligado no Windows.</summary>
        private bool Frozen { get { return !motion || State == SplashState.Error; } }
        private double Now { get { return clock.Elapsed.TotalSeconds; } }

        // ---- medidas ----

        /// <summary>Um "pixel" da arte: 2 px em 100%, 3 em 125% e 150%, 4 em 200%.</summary>
        private int Dot { get { return Math.Max(1, (int)Math.Round(2 * Ui, MidpointRounding.AwayFromZero)); } }
        protected virtual int HeroPx() { return S(HeroHeight); }
        protected virtual int BodyPx() { return 0; }
        protected virtual int BarRight() { return ClientSize.Width - S(Pad); }
        protected int WindowHeight() { return HeroPx() + BodyPx() + S(LaneHeight + BarSpace + 22); }
        private Rectangle LaneArea() { int y = HeroPx() + BodyPx(); return new Rectangle(0, y, ClientSize.Width, ClientSize.Height - y); }
        protected Rectangle BarRect()
        {
            int d = Dot;
            return new Rectangle(S(Pad), HeroPx() + BodyPx() + S(LaneHeight), (BarRight() - S(Pad)) / d * d, 8 * d);
        }
        private Rectangle HeroBox() { return R(392, 10, 224, 182); }
        private Rectangle HeroArea() { return new Rectangle(S(TextLeft + TextWidthBase), 0, ClientSize.Width - S(TextLeft + TextWidthBase), S(HeroHeight)); }

        /// <summary>Ajusta o tamanho à escala e centraliza no monitor do ponteiro, como o CenterScreen fazia.</summary>
        protected void Place()
        {
            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Size size = new Size(S(BaseWidth), WindowHeight());
            Bounds = new Rectangle(area.X + Math.Max(0, (area.Width - size.Width) / 2), area.Y + Math.Max(0, (area.Height - size.Height) / 2), size.Width, size.Height);
        }

        // ---- estado ----

        protected void SetVersion(string v) { version = v ?? ""; Redraw(); }

        protected void SetView(SplashState state, string head, string sub)
        {
            State = state;
            headline = head ?? "";
            detail = sub ?? "";
            AccessibleDescription = headline + ". " + detail;
            Redraw();
        }

        protected void StartSteps(int count, int done)
        {
            steps = count;
            tipFrom = tipTo = 0;
            Reach(done);
        }

        /// <summary>Etapas concluídas até agora. O corredor dispara até a marca e segue correndo no lugar.</summary>
        protected void Reach(int done)
        {
            double target = Math.Min(1, (double)done / steps);
            tipFrom = Tip();
            tipTo = Math.Max(tipFrom, target);
            tipSince = Now;
            lastTip = tipTo;
            Invalidate();
        }

        private double Tip()
        {
            if (Frozen) return tipTo;
            double t = Math.Min(1, (Now - tipSince) / DashSeconds);
            return tipFrom + (tipTo - tipFrom) * (1 - Math.Pow(1 - t, 3));
        }

        /// <summary>Barra cheia, clarão de estrelas e só então <paramref name="done"/>. Menos de 1 s; o Hub já está aberto.</summary>
        protected void Celebrate(Action done)
        {
            Reach(steps);
            if (Frozen) { done(); return; }
            finishAt = Now + 0.45;
            var wait = new System.Windows.Forms.Timer { Interval = 950 };
            wait.Tick += delegate { wait.Stop(); wait.Dispose(); done(); };
            wait.Start();
        }

        protected void ShowStopped() { State = SplashState.Error; tipFrom = tipTo = lastTip; }

        protected void Redraw()
        {
            if (still != null) { still.Dispose(); still = null; }
            Invalidate();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            if (win11) SplashNative.RoundWithDwm(Handle, Pal.BorderHi);
            if (!Frozen) anim.Start();
            if (loading) return;
            loading = true;
            LoadSprite(false);
            LoadSprite(true);
        }

        private void LoadSprite(bool forRunner)
        {
            Thread t = new Thread(delegate ()
            {
                ShinySprite s = ShinySprites.Load(forRunner);
                try { BeginInvoke(new MethodInvoker(delegate { Deliver(s, forRunner); })); }
                catch { if (s != null) s.Dispose(); } // a janela já fechou
            });
            t.IsBackground = true;
            t.Start();
        }

        private void Deliver(ShinySprite s, bool forRunner)
        {
            if (IsDisposed) { if (s != null) s.Dispose(); return; }
            if (forRunner) runner = s;
            else { hero = s; heroAt = Now; }
            Invalidate();
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            if (!win11 && Width > 0 && Height > 0)
            {
                Region old = Region;
                using (GraphicsPath p = Theme.RoundedRect(new Rectangle(0, 0, Width, Height), S(8))) Region = new Region(p);
                if (old != null) old.Dispose();
            }
            Redraw();
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x02E0) // WM_DPICHANGED: foi para um monitor com outra escala
            {
                Ui = (m.WParam.ToInt64() & 0xffff) / 96f;
                var r = (SplashNative.RECT)Marshal.PtrToStructure(m.LParam, typeof(SplashNative.RECT));
                Bounds = new Rectangle(r.Left, r.Top, S(BaseWidth), WindowHeight());
                OnScaleChanged();
                Redraw();
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected virtual void OnScaleChanged() { }

        // ---- cores ----

        private static Color Accent(SplashState s)
        {
            switch (s)
            {
                case SplashState.Update: return Color.FromArgb(20, 184, 166);   // --teal
                case SplashState.Rollback: return Color.FromArgb(245, 158, 11); // --amber
                case SplashState.Error: return Color.FromArgb(239, 68, 68);     // --red
                default: return Color.FromArgb(59, 130, 246);                   // --accent-hi
            }
        }

        private static Color AccentDeep(SplashState s)
        {
            switch (s)
            {
                case SplashState.Update: return Color.FromArgb(15, 118, 110);
                case SplashState.Rollback: return Color.FromArgb(180, 83, 9);
                case SplashState.Error: return Color.FromArgb(185, 28, 28);
                default: return Color.FromArgb(29, 78, 216);                    // --accent-deep
            }
        }

        private Color HeadColor()
        {
            if (State == SplashState.Rollback) return Color.FromArgb(252, 211, 77); // --warn-text
            if (State == SplashState.Error) return Color.FromArgb(252, 165, 165);   // --err-text
            return Pal.Text;
        }

        // ---- desenho ----

        protected override void OnPaint(PaintEventArgs e)
        {
            if (ClientSize.Width <= 0 || ClientSize.Height <= 0) return;
            if (still == null) still = DrawStill();
            Graphics g = e.Graphics;
            Rectangle clip = Rectangle.Intersect(e.ClipRectangle, ClientRectangle);
            g.CompositingMode = CompositingMode.SourceCopy;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.DrawImage(still, clip, clip, GraphicsUnit.Pixel);
            g.CompositingMode = CompositingMode.SourceOver;
            g.SmoothingMode = SmoothingMode.None;
            if (clip.IntersectsWith(HeroArea())) DrawHero(g);
            if (clip.IntersectsWith(LaneArea())) DrawLane(g);
        }

        private Bitmap DrawStill()
        {
            int w = ClientSize.Width, h = ClientSize.Height, hero = HeroPx();
            Bitmap bmp = new Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppRgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Pal.Deep);
                Rectangle top = new Rectangle(0, 0, w, hero);
                using (var br = new LinearGradientBrush(new Rectangle(0, -1, w, hero + 2), Pal.Card, Pal.Bg, 90f)) g.FillRectangle(br, top);
                DrawHalo(g, top);
                using (var line = new SolidBrush(Pal.Border)) g.FillRectangle(line, 0, hero, w, Math.Max(1, S(1)));
                DrawBrand(g);
                DrawStatus(g);

                // Trilho da barra: moldura de pixel sem os cantos
                Rectangle bar = BarRect();
                int d = Dot;
                g.SmoothingMode = SmoothingMode.None;
                using (var frame = new SolidBrush(Pal.BorderHi))
                using (var inner = new SolidBrush(Pal.Bg))
                using (var shade = new SolidBrush(Pal.Deep))
                {
                    g.FillRectangle(frame, bar.X + d, bar.Y, bar.Width - 2 * d, bar.Height);
                    g.FillRectangle(frame, bar.X, bar.Y + d, bar.Width, bar.Height - 2 * d);
                    g.FillRectangle(inner, bar.X + d, bar.Y + d, bar.Width - 2 * d, bar.Height - 2 * d);
                    g.FillRectangle(shade, bar.X + d, bar.Y + d, bar.Width - 2 * d, d);
                }
                if (!win11)
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    using (GraphicsPath p = Theme.RoundedRect(new Rectangle(0, 0, w - 1, h - 1), S(8))) using (Pen pen = new Pen(Pal.BorderHi)) g.DrawPath(pen, p);
                }
            }
            return bmp;
        }

        // Halo em blocos com pontilhado ordenado, como degradê de 16 bits, e a sombra no chão
        private static readonly int[] Bayer = { 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 };
        private void DrawHalo(Graphics g, Rectangle top)
        {
            Rectangle box = HeroBox();
            int c = 2 * Dot;
            double cx = box.X + box.Width / 2.0, cy = box.Y + box.Height * 0.5, rad = S(150);
            int peak = State == SplashState.Error ? 11 : 22;
            for (int row = 0; row * c < top.Height; row++)
                for (int col = (int)Math.Max(0, (cx - rad) / c); col * c < Math.Min(top.Width, cx + rad); col++)
                {
                    double dx = col * c + c / 2.0 - cx, dy = row * c + c / 2.0 - cy;
                    double v = 1 - Math.Sqrt(dx * dx + dy * dy) / rad;
                    if (v <= 0) continue;
                    int level = (int)(v * 6 + Bayer[(row & 3) * 4 + (col & 3)] / 16.0);
                    if (level <= 0) continue;
                    using (var br = new SolidBrush(Color.FromArgb(level * peak / 2, Gold)))
                        g.FillRectangle(br, col * c, row * c, c, Math.Min(c, top.Height - row * c));
                }
            using (var br = new SolidBrush(Color.FromArgb(105, Pal.Deep)))
                for (int i = -2; i <= 2; i++)
                {
                    int half = S(78) / c * c - Math.Abs(i) * Math.Abs(i) * 3 * c;
                    g.FillRectangle(br, (int)cx - half, box.Bottom - c + i * c, half * 2, c);
                }
        }

        private void DrawBrand(Graphics g)
        {
            Rectangle mark = R(Pad, BrandTop, 64, 64);
            if (logo != null)
            {
                GraphicsState saved = g.Save();
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.DrawImage(logo, mark);
                g.Restore(saved);
            }

            int x = mark.Right + S(18), px = S(30);
            DrawTitle(g, "Nexo", "PokeBot", x, S(BrandTop + 29) - (int)Math.Round(px * 0.92), px); // linha de base (ascendente 0,92)
            SplashNative.Text(g, version.Length == 0 ? "Hub multi-contas" : "v" + version + "  ·  Hub multi-contas", S(13), false,
                new Rectangle(x, S(BrandTop + 38), S(TextLeft + TextWidthBase) - x, S(20)), Pal.Muted, false, false);
        }

        private void DrawTitle(Graphics g, string a, string b, int x, int y, int px)
        {
            GraphicsState saved = g.Save();
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
            bool pixel = PixelFonts != null;
            using (Font f = pixel ? new Font(PixelFonts.Families[0], px, FontStyle.Regular, GraphicsUnit.Pixel) : new Font("Segoe UI Semibold", px, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var fmt = new StringFormat(StringFormat.GenericTypographic))
            using (var white = new SolidBrush(Pal.Text))
            using (var blue = new SolidBrush(Color.FromArgb(59, 130, 246)))
            {
                float wa = g.MeasureString(a, f, PointF.Empty, fmt).Width;
                g.DrawString(a, f, white, x, y, fmt);
                g.DrawString(b, f, blue, x + (int)Math.Round(wa + px * 0.24), y, fmt);
            }
            g.Restore(saved);
        }

        private static System.Drawing.Text.PrivateFontCollection LoadPixelFont()
        {
            try
            {
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("launcher-title.ttf"))
                {
                    if (s == null) return null;
                    byte[] data = new byte[s.Length];
                    int got = 0, n;
                    while (got < data.Length && (n = s.Read(data, got, data.Length - got)) > 0) got += n;
                    IntPtr mem = Marshal.AllocCoTaskMem(data.Length); // a coleção usa esta memória até o processo sair
                    Marshal.Copy(data, 0, mem, data.Length);
                    var fonts = new System.Drawing.Text.PrivateFontCollection();
                    fonts.AddMemoryFont(mem, data.Length);
                    return fonts.Families.Length > 0 ? fonts : null;
                }
            }
            catch { return null; }
        }

        protected virtual void DrawStatus(Graphics g)
        {
            DrawBadge(g, R(Pad, StatusTop + 3, 30, 30));
            int w = S(TextWidthBase), y = S(StatusTop);
            int hh = Math.Min(S(44), SplashNative.WrappedHeight(g, headline, S(16), true, w));
            SplashNative.Text(g, headline, S(16), true, new Rectangle(S(TextLeft), y, w, hh), HeadColor(), true, false);
            y += hh + S(2);
            SplashNative.Text(g, detail, S(13), false, new Rectangle(S(TextLeft), y, w, HeroPx() - y - S(4)), Pal.Muted, true, false);
        }

        protected void DrawBadge(Graphics g, Rectangle r)
        {
            Color c = Accent(State);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            using (var br = new SolidBrush(Color.FromArgb(44, c))) g.FillEllipse(br, r);
            float u = r.Width / 30f, cx = r.X + r.Width / 2f, cy = r.Y + r.Height / 2f;
            Color ink = Color.FromArgb(Math.Min(255, c.R + 50), Math.Min(255, c.G + 50), Math.Min(255, c.B + 50));
            using (Pen p = new Pen(ink, 2.2f * u) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
            using (Brush b = new SolidBrush(ink))
            {
                if (State == SplashState.Update)
                {
                    g.DrawLine(p, cx, cy + 6 * u, cx, cy - 5.5f * u);
                    g.DrawLines(p, new[] { new PointF(cx - 5 * u, cy - 1 * u), new PointF(cx, cy - 6 * u), new PointF(cx + 5 * u, cy - 1 * u) });
                }
                else if (State == SplashState.Rollback)
                {
                    g.DrawArc(p, cx - 6 * u, cy - 6 * u, 12 * u, 12 * u, 205, 290);
                    g.DrawLines(p, new[] { new PointF(cx - 6.5f * u, cy - 7.5f * u), new PointF(cx - 6 * u, cy - 2.6f * u), new PointF(cx - 1.2f * u, cy - 3.2f * u) });
                }
                else if (State == SplashState.Error)
                {
                    g.DrawLine(p, cx, cy - 6.5f * u, cx, cy + 1.5f * u);
                    g.FillEllipse(b, cx - 1.5f * u, cy + 4.6f * u, 3 * u, 3 * u);
                }
                else
                {
                    PointF[] tri = { new PointF(cx - 3.4f * u, cy - 5 * u), new PointF(cx + 5 * u, cy), new PointF(cx - 3.4f * u, cy + 5 * u) };
                    g.FillPolygon(b, tri);
                    g.DrawPolygon(p, tri);
                }
            }
            g.PixelOffsetMode = PixelOffsetMode.Default;
        }

        /// <summary>Estrela de shiny: 4 pontas em blocos, dourada com miolo claro.</summary>
        private static void DrawStar(Graphics g, double x, double y, int radius, int cell, int alpha)
        {
            if (radius < 1 || alpha <= 4) return;
            int cx = (int)Math.Round(x / cell) * cell, cy = (int)Math.Round(y / cell) * cell;
            Color[] tone = { radius > 3 ? GoldDeep : Gold, Gold, GoldHi };
            for (int layer = radius > 3 ? 0 : 1; layer < 3; layer++)
            {
                double r = layer == 0 ? radius : layer == 1 ? (radius > 3 ? radius * 0.8 : radius) : radius * 0.5;
                using (var br = new SolidBrush(Color.FromArgb(alpha, tone[layer])))
                    for (int row = -(int)r; row <= (int)r; row++)
                    {
                        double k = Math.Sqrt(r) - Math.Sqrt(Math.Abs(row));
                        int half = (int)(k * k + 1e-6);
                        g.FillRectangle(br, cx - half * cell, cy + row * cell, (2 * half + 1) * cell, cell);
                    }
            }
        }

        private static void DrawBurst(Graphics g, double x, double y, double reach, int cell, double t)
        {
            if (t < 0 || t >= 1) return;
            double far = 1 - Math.Pow(1 - t, 2);
            for (int i = 0; i < 10; i++)
            {
                double a = Math.PI * 2 * i / 10 - Math.PI / 2, r = reach * far * (i % 2 == 0 ? 1 : 0.68);
                DrawStar(g, x + Math.Cos(a) * r, y + Math.Sin(a) * r, t < 0.55 ? 3 : t < 0.8 ? 2 : 1, cell, (int)(255 * (1 - t * t)));
            }
        }

        // Brilhos em volta do shiny: posição (fração da caixa), raio máximo, período e fase
        private static readonly double[][] Twinkles =
        {
            new[] { 0.06, 0.20, 5, 2.6, 0.0 }, new[] { 0.93, 0.12, 4, 2.2, 0.35 }, new[] { 0.02, 0.66, 3, 1.9, 0.6 }, new[] { 0.98, 0.58, 5, 2.9, 0.75 },
            new[] { 0.30, 0.03, 3, 2.1, 0.5 }, new[] { 0.72, 0.02, 2, 1.7, 0.15 }, new[] { 0.14, 0.93, 2, 2.0, 0.85 }, new[] { 0.88, 0.90, 3, 2.4, 0.2 },
        };

        private void DrawHero(Graphics g)
        {
            Rectangle box = HeroBox();
            double cx = box.X + box.Width / 2.0, cy = box.Y + box.Height / 2.0, now = Now;
            if (hero != null)
            {
                int k = Math.Max(1, Math.Min(box.Width / (hero.Width - 2), box.Height / (hero.Height - 2)));
                int w = hero.Width * k, h = hero.Height * k;
                g.DrawImage(hero.At(Frozen ? 0 : now), new Rectangle((int)cx - w / 2, box.Bottom - h + k, w, h), 0, 0, hero.Width, hero.Height, GraphicsUnit.Pixel);
            }
            else if (now > StarAfter || Frozen)
            {
                double pulse = Frozen ? 1 : 0.5 + 0.5 * Math.Sin(now * 2.4);
                DrawStar(g, cx, cy - S(6), 8, S(9), 205 + (int)(50 * pulse));
            }
            if (State == SplashState.Error) return;
            foreach (double[] t in Twinkles)
            {
                double phase = Frozen ? 0.5 : (now / t[3] + t[4]) % 1;
                double grow = Math.Sin(Math.PI * Math.Min(1, phase / 0.6)); // acende, some e descansa
                if (phase < 0.6) DrawStar(g, box.X + box.Width * t[0], box.Y + box.Height * t[1], (int)Math.Round(t[2] * grow), Dot, 120 + (int)(135 * grow));
            }
            if (hero != null && !Frozen) DrawBurst(g, cx, cy, S(100), Dot, (now - heroAt) / 0.9);
        }

        private void DrawLane(Graphics g)
        {
            int d = Dot;
            double now = Now;
            Rectangle bar = BarRect();
            Rectangle inner = new Rectangle(bar.X + d, bar.Y + d, bar.Width - 2 * d, bar.Height - 2 * d);
            bool back = State == SplashState.Rollback;
            double tip = Tip();
            int left = inner.X, right = inner.X + (int)(inner.Width * tip) / d * d;
            double nose = right;
            if (back)
            {
                // Voltar a versão não tem etapas conhecidas: um trecho atravessa a barra para a esquerda, sem fim
                double u = Frozen ? 0.5 : now / 2.8 % 1;
                nose = inner.Right + S(70) - u * (inner.Width + S(260));
                left = Math.Max(inner.X, (int)nose / d * d);
                right = Math.Min(inner.Right, ((int)nose + S(190)) / d * d);
            }
            else
            {
                using (var mark = new SolidBrush(Pal.Border))
                    for (int i = 1; i < steps; i++) g.FillRectangle(mark, inner.X + inner.Width * i / steps / d * d - d, inner.Y, d, inner.Height);
                if (!Frozen && tipTo < 1)
                {
                    // Etapa em andamento, sem porcentagem: um pulso corre da ponta até a próxima marca
                    int ahead = inner.Width / steps;
                    int px = right + (int)(ahead * (now / 1.3 % 1));
                    for (int i = 0; i < 3; i++)
                    {
                        int x = (px - i * 5 * d) / d * d;
                        if (x < right || x + 3 * d > right + ahead) continue;
                        using (var br = new SolidBrush(Color.FromArgb(110 - i * 34, Accent(State)))) g.FillRectangle(br, x, inner.Y + 2 * d, 3 * d, inner.Height - 4 * d);
                    }
                }
            }
            if (right > left) DrawFill(g, new Rectangle(left, inner.Y, right - left, inner.Height), back, now);

            // Corredor
            int room = S(LaneHeight - 6);
            int k = runner == null ? 1 : Math.Max(1, Math.Min(room / (runner.Height - 2), S(100) / (runner.Width - 2)));
            int w = runner == null ? 11 * d : runner.Width * k, h = runner == null ? 11 * d : runner.Height * k;
            int rx = (int)(back ? nose - w * 0.45 : nose - w * 0.55);
            if (!back) rx = Math.Max(bar.X, Math.Min(bar.Right - w + S(4), rx));
            int hop = Frozen ? 0 : (int)(Math.Abs(Math.Sin(Math.PI * now / 0.34)) * S(6));
            int ry = bar.Y - h + k - hop;
            if (!Frozen) DrawTrail(g, back ? rx + w * 0.75 : rx + w * 0.25, bar.Y, h, back, now);
            if (runner != null)
            {
                runner.Face(!back);
                g.DrawImage(runner.At(Frozen ? 0 : now), new Rectangle(rx, ry, w, h), 0, 0, runner.Width, runner.Height, GraphicsUnit.Pixel);
            }
            else if (State != SplashState.Error && (Frozen || now > StarAfter)) DrawStar(g, rx + w / 2.0, ry + h / 2.0, 5, d, 255);

            if (finishAt >= 0 && now >= finishAt)
            {
                double t = (now - finishAt) / 0.5;
                if (t < 0.6) using (var br = new SolidBrush(Color.FromArgb((int)(190 * (1 - t / 0.6)), GoldHi))) g.FillRectangle(br, inner);
                DrawBurst(g, rx + w / 2.0, bar.Y - h / 2.0, S(72), d, t);
                DrawBurst(g, bar.X + bar.Width * 0.62, bar.Y - S(6), S(38), d, t * 1.15);
                DrawBurst(g, bar.X + bar.Width * 0.3, bar.Y - S(6), S(38), d, t * 1.3);
            }
        }

        private void DrawFill(Graphics g, Rectangle f, bool back, double now)
        {
            int d = Dot;
            Color hi = Accent(State);
            using (var body = new SolidBrush(hi)) g.FillRectangle(body, f);
            using (var low = new SolidBrush(AccentDeep(State))) g.FillRectangle(low, f.X, f.Bottom - 2 * d, f.Width, 2 * d);
            GraphicsState saved = g.Save();
            g.SetClip(f, CombineMode.Intersect);
            // Listras em degrau passando para trás: é o chão correndo
            int period = 12 * d, move = Frozen ? 0 : (int)(now * 46 * Ui) / d * d % period;
            using (var stripe = new SolidBrush(Color.FromArgb(46, 255, 255, 255)))
                for (int x = f.X - 2 * period + (back ? move : period - move); x < f.Right + period; x += period)
                    for (int row = 1; row < 6; row++) g.FillRectangle(stripe, x + (back ? row : 5 - row) * d, f.Y + row * d, 5 * d, d);
            using (var shine = new SolidBrush(Color.FromArgb(120, 255, 255, 255))) g.FillRectangle(shine, f.X, f.Y, f.Width, d);
            if (State != SplashState.Error)
                using (var edge = new SolidBrush(Gold)) using (var pale = new SolidBrush(GoldHi))
                {
                    int x = back ? f.X : f.Right - 2 * d;
                    g.FillRectangle(edge, x, f.Y, 2 * d, f.Height);
                    g.FillRectangle(pale, x, f.Y, 2 * d, d);
                }
            g.Restore(saved);
        }

        // Estrelas que ficam para trás: cada uma nasce no corredor, recua, encolhe e some. Tudo sai do relógio.
        private void DrawTrail(Graphics g, double x, int ground, int height, bool back, double now)
        {
            const double every = 0.085, life = 0.95;
            int newest = (int)(now / every);
            for (int i = 0; i < (int)(life / every); i++)
            {
                int id = newest - i;
                double age = (now - id * every) / life;
                if (id < 0 || age >= 1) continue;
                int seed = (id * 7919 + 13) % 97;
                double sx = age * S(118) + seed % 9 * S(1);
                double sy = ground - S(5) - (seed / 97.0) * height * 0.72 + age * S(5);
                DrawStar(g, back ? x + sx : x - sx, sy, age < 0.35 ? 2 + seed % 2 : age < 0.7 ? 2 : 1, Dot, (int)(255 * (1 - age * age)));
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                anim.Dispose();
                if (still != null) { still.Dispose(); still = null; }
                if (hero != null) { hero.Dispose(); hero = null; }
                if (runner != null) { runner.Dispose(); runner = null; }
                if (logo != null) logo.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>Erro do launcher no mesmo visual (o texto é o mesmo de antes; a primeira parte vira o título).</summary>
    internal sealed class SplashError : SplashWindow
    {
        private readonly string head, body, full;
        private readonly SplashButton ok;

        private SplashError(string message, string title, string version) : base(version)
        {
            ShowStopped();
            Text = title;
            ShowInTaskbar = true;
            KeyPreview = true;
            full = message ?? "";
            string norm = full.Replace("\r\n", "\n");
            int cut = norm.IndexOf("\n\n", StringComparison.Ordinal);
            head = cut > 0 ? norm.Substring(0, cut) : norm;
            body = cut > 0 ? norm.Substring(cut + 2) : "";
            AccessibleDescription = full;
            AccessibleRole = AccessibleRole.Alert;
            ok = new SplashButton { Text = "OK", DialogResult = DialogResult.OK, BackColor = Pal.Deep };
            Controls.Add(ok);
            AcceptButton = ok;
            CancelButton = ok;
            // Ctrl+C copia o texto, como na caixa de mensagem do Windows
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.Control && e.KeyCode == Keys.C) { try { Clipboard.SetText(full); } catch { } } };
            Shown += delegate { Activate(); ok.Focus(); };
            Place();
            PlaceButton();
        }

        /// <summary>Mostra e espera o OK. Se o desenho falhar, vale a caixa de mensagem comum.</summary>
        public static void Show(string message, string title, string version)
        {
            try
            {
                using (var f = new SplashError(message, title, version)) f.ShowDialog();
            }
            catch
            {
                MessageBox.Show(message, title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        protected override void OnScaleChanged() { PlaceButton(); }
        protected override int BarRight() { return ClientSize.Width - S(Pad + 104 + 20); }

        private int Wrapped(string text, int px, bool strong, int width)
        {
            using (var bmp = new Bitmap(1, 1))
            using (Graphics g = Graphics.FromImage(bmp)) return SplashNative.WrappedHeight(g, text, px, strong, width);
        }

        private int HeadPx() { return Wrapped(head, S(16), true, S(TextWidthBase)); }
        private int TextPx() { return Wrapped(body, S(13), false, S(BaseWidth - 2 * Pad)); }
        protected override int HeroPx() { return Math.Max(base.HeroPx(), S(118 + 14) + HeadPx()); }
        protected override int BodyPx() { int h = TextPx(); return h > 0 ? S(16) + h : 0; }

        private void PlaceButton()
        {
            ok.Ui = Ui;
            Rectangle bar = BarRect();
            ok.Bounds = new Rectangle(ClientSize.Width - S(Pad + 104), bar.Y + bar.Height / 2 - S(17), S(104), S(34));
        }

        protected override void DrawStatus(Graphics g)
        {
            DrawBadge(g, R(Pad, 121, 30, 30));
            SplashNative.Text(g, head, S(16), true, new Rectangle(S(TextLeft), S(118), S(TextWidthBase), HeadPx()), Color.FromArgb(252, 165, 165), true, false);
            SplashNative.Text(g, body, S(13), false, new Rectangle(S(Pad), HeroPx() + S(16), S(BaseWidth - 2 * Pad), TextPx()), Pal.Muted, true, false);
        }
    }

    /// <summary>Botão do erro: teclado, foco e acessibilidade do Button comum, só o desenho é próprio.</summary>
    internal sealed class SplashButton : Button
    {
        public float Ui = 1f;
        private bool hover;

        public SplashButton() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true); Cursor = Cursors.Hand; }
        protected override void OnMouseEnter(EventArgs e) { hover = true; base.OnMouseEnter(e); Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; base.OnMouseLeave(e); Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int focus = Math.Max(1, (int)Math.Round(2 * Ui));
            Rectangle r = new Rectangle(focus, focus, Width - 2 * focus - 1, Height - 2 * focus - 1);
            Color fill = hover ? Color.FromArgb(59, 130, 246) : Color.FromArgb(37, 99, 235);
            using (GraphicsPath p = Theme.RoundedRect(r, (int)Math.Round(6 * Ui)))
            using (var br = new SolidBrush(fill))
            {
                g.FillPath(br, p);
                if (Focused && ShowFocusCues) using (Pen pen = new Pen(Color.FromArgb(191, 219, 254), focus)) g.DrawPath(pen, p);
            }
            SplashNative.Text(g, Text, (int)Math.Round(14 * Ui), true, ClientRectangle, Color.White, false, true);
        }
    }

    /// <summary>Splash do launcher: aparece enquanto o Hub sobe e conduz o período de teste depois de um update.</summary>
    internal sealed class LaunchSplash : SplashWindow
    {
        private const long ReadyTimeoutMs = 60 * 1000;     // versão em teste sem 'ready' em 1 min: não subiu
        private const long HubTimeoutMs = 3 * 60 * 1000;   // subiu mas o Hub não falou com o main em 3 min
        private const long NormalMaxMs = 30 * 1000;        // abertura comum: o splash some sozinho

        private readonly string root;
        private readonly System.Windows.Forms.Timer timer;
        private Process proc;
        private long launchAt;
        private BootGuard.Probation probation;
        private bool readySeen;
        private long readyAt;
        private bool busy;

        public LaunchSplash(string root, Process proc, long launchAt, BootGuard.Probation pending) : base(ReadVersion(root))
        {
            this.root = root;
            this.proc = proc;
            this.launchAt = launchAt;
            probation = pending ?? BootGuard.ReadProbation(root);

            Text = "Nexo PokeBot";
            ShowInTaskbar = true;
            Place();
            if (probation != null)
            {
                SetView(SplashState.Update, "Abrindo a " + Ver(probation.To, "versão nova") + " pela primeira vez", "Atualização aplicada. Se ela não abrir, a anterior volta sozinha.");
                StartSteps(3, proc == null ? 0 : 1);
            }
            else
            {
                SetView(SplashState.Open, "Abrindo o Hub", "Preparando o painel e as suas contas.");
                StartSteps(3, 1); // 1: processo do Hub iniciado, 2: sinal 'ready', 3: sinal 'hub'
            }

            timer = new System.Windows.Forms.Timer { Interval = 200 };
            timer.Tick += delegate { OnTick(); };
            timer.Start();
        }

        private static string Ver(string v, string unknown) { return string.IsNullOrEmpty(v) ? unknown : "v" + v; }

        private static string ReadVersion(string root)
        {
            try
            {
                string pkg = File.ReadAllText(Path.Combine(root, "package.json"), Encoding.UTF8);
                var m = System.Text.RegularExpressions.Regex.Match(pkg, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : "";
            }
            catch { return ""; }
        }

        private static bool Exited(Process p)
        {
            try { return p == null || p.HasExited; }
            catch { return false; }
        }

        private void Finish()
        {
            timer.Stop();
            Close();
        }

        // O Hub sai com este código quando falha ao abrir (já avisou na tela; ver crash-guard.mjs)
        private const int StartupFailedExit = 78;

        private static int ExitCodeOf(Process p)
        {
            try { return p == null ? 0 : p.ExitCode; }
            catch { return 0; }
        }

        private void OnTick()
        {
            if (busy || string.IsNullOrEmpty(root)) return;
            long now = BootGuard.NowMs();
            long elapsed = now - launchAt;
            string stage = BootGuard.ReadSignalStage(root, launchAt);
            if (stage == "hub")
            {
                if (probation != null) BootGuard.Clear(root);
                timer.Stop();
                Celebrate(Finish);
                return;
            }
            if (stage == "ready" && !readySeen)
            {
                readySeen = true;
                readyAt = now;
                if (probation != null) SetView(SplashState.Update, "Conferindo a " + Ver(probation.To, "versão nova"), "O programa abriu. Falta o Hub responder.");
                Reach(2);
            }
            bool exited = Exited(proc);
            if (probation == null)
            {
                // Abertura comum: outra janela já aberta (segunda instância) ou o Hub demorou; o splash não fica no caminho
                if ((exited && elapsed > 1500) || elapsed > NormalMaxMs)
                {
                    int code = exited ? ExitCodeOf(proc) : 0;
                    if (code != 0 && code != StartupFailedExit && !readySeen)
                    {
                        timer.Stop();
                        Hide();
                        SplashError.Show(
                            "O Nexo PokeBot fechou antes de abrir (código " + code + ").\n\n" +
                            "O antivírus pode ter bloqueado algum arquivo. Se continuar, baixe de novo em " +
                            "github.com/felipegakkeku/nexo-pokebot/releases. Suas contas e sessões ficam preservadas.",
                            "Nexo PokeBot", ReadVersion(root));
                    }
                    Finish();
                }
                return;
            }
            if (exited && readySeen && ExitCodeOf(proc) != StartupFailedExit)
            {
                // Subiu e fechou (ex.: reinício do sincronizar): a próxima abertura decide
                Finish();
                return;
            }
            if (exited || (!readySeen && elapsed > ReadyTimeoutMs) || (readySeen && now - readyAt > HubTimeoutMs))
            {
                StartRollback();
            }
        }

        private void StartRollback()
        {
            busy = true;
            BootGuard.Probation p = probation;
            string back = string.IsNullOrEmpty(p.From) ? "a versão anterior" : "a v" + p.From;
            SetView(SplashState.Rollback, "Voltando para " + back, "A " + Ver(p.To, "versão nova") + " não abriu. Suas contas e sessões ficam preservadas.");
            StartSteps(3, 0);
            Thread worker = new Thread(delegate ()
            {
                string err;
                bool ok = BootGuard.Rollback(root, p, out err);
                try { BeginInvoke(new MethodInvoker(delegate { AfterRollback(ok, err, back); })); } catch { }
            });
            worker.IsBackground = true;
            worker.Start();
        }

        private void AfterRollback(bool ok, string err, string back)
        {
            string to = probation.To;
            probation = null;
            if (!ok)
            {
                timer.Stop();
                Hide();
                SplashError.Show(
                    "A v" + to + " não abriu neste computador e não deu para voltar sozinho (" + err + ").\n\n" +
                    "Baixe o ZIP da versão mais recente em github.com/felipegakkeku/nexo-pokebot/releases e extraia " +
                    "por cima da pasta do Nexo PokeBot. Suas contas e sessões ficam preservadas.",
                    "Nexo PokeBot", ReadVersion(root));
                Close();
                return;
            }
            SetVersion(ReadVersion(root));
            SetView(SplashState.Open, "Abrindo o Hub", "Voltou para " + back + ".");
            StartSteps(3, 0);
            string launchErr;
            launchAt = BootGuard.NowMs();
            readySeen = false;
            if (PokeBotMainForm.TryLaunchElectronHub(out launchErr))
            {
                proc = PokeBotMainForm.LastHubProcess;
                Reach(1);
                busy = false;
                return;
            }
            timer.Stop();
            Hide();
            SplashError.Show(launchErr ?? "Não deu para abrir o Nexo PokeBot.", "Nexo PokeBot", ReadVersion(root));
            Close();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { timer.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>
    /// Instalação por usuário, sem administrador: copia o app para %LOCALAPPDATA%\Programs\Nexo PokeBot,
    /// cria atalhos (Área de Trabalho e Menu Iniciar) e a entrada de desinstalação em HKCU.
    /// Contas e sessões ficam na pasta de dados (%LOCALAPPDATA%\Nexo PokeBot) e não passam por aqui.
    /// </summary>
    internal static class Installer
    {
        public const string SkipMarker = ".pokebot-install-skip";
        private const string UninstallKey = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NexoPokeBot";
        private const string ExeName = "Nexo PokeBot.exe";
        private const string ShortcutName = "Nexo PokeBot.lnk";

        public static string InstallDir
        {
            get
            {
                string over = Environment.GetEnvironmentVariable("NEXO_INSTALL_DIR");
                if (!string.IsNullOrEmpty(over)) return Path.GetFullPath(over);
                return Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"), "Nexo PokeBot");
            }
        }

        private static string DataDir
        {
            get
            {
                string over = Environment.GetEnvironmentVariable("NEXO_DATA_DIR");
                if (!string.IsNullOrEmpty(over)) return over;
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nexo PokeBot");
            }
        }

        private static bool ShellIntegration
        {
            get { return Environment.GetEnvironmentVariable("NEXO_INSTALL_NO_SHELL") != "1"; }
        }

        private static bool SamePath(string a, string b)
        {
            try
            {
                return string.Equals(Path.GetFullPath(a).TrimEnd('\\'), Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        public static string ReadVersion(string root)
        {
            try
            {
                string pkg = File.ReadAllText(Path.Combine(root, "package.json"), Encoding.UTF8);
                var m = System.Text.RegularExpressions.Regex.Match(pkg, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : "";
            }
            catch { return ""; }
        }

        private static int CompareVersions(string a, string b)
        {
            string[] pa = (a ?? "").Split('.'), pb = (b ?? "").Split('.');
            for (int i = 0; i < Math.Max(pa.Length, pb.Length); i++)
            {
                int x = 0, y = 0;
                if (i < pa.Length) int.TryParse(pa[i], out x);
                if (i < pb.Length) int.TryParse(pb[i], out y);
                if (x != y) return x.CompareTo(y);
            }
            return 0;
        }

        /// <summary>
        /// Oferece instalar quando o launcher abre de uma pasta solta (ZIP extraído) e não há instalação igual ou mais nova.
        /// Devolve true quando a instalação assumiu (o chamador não abre mais nada).
        /// </summary>
        public static bool MaybeOffer(string root)
        {
            if (string.IsNullOrEmpty(root)) return false;
            if (SamePath(root, InstallDir)) return false;
            if (Directory.Exists(Path.Combine(root, ".git"))) return false;     // pasta de desenvolvimento
            if (File.Exists(Path.Combine(root, SkipMarker))) return false;
            string mine = ReadVersion(root);
            string installedExe = Path.Combine(InstallDir, ExeName);
            bool installed = File.Exists(installedExe);
            string theirs = installed ? ReadVersion(InstallDir) : "";
            if (installed && CompareVersions(mine, theirs) <= 0) return false;

            string text = installed
                ? "Já existe um Nexo PokeBot instalado (v" + theirs + "). Atualizar com esta cópia (v" + mine + ")?\n\n" +
                  "Se ele estiver aberto, será fechado e reaberto na versão nova.\n\n" +
                  "Sim: atualiza a instalação e abre por ela.\nNão: abre desta pasta e não pergunta de novo."
                : "Instalar o Nexo PokeBot neste computador?\n\n" +
                  "Ele vai para " + InstallDir + ", ganha atalho na Área de Trabalho e no Menu Iniciar e aparece em " +
                  "Aplicativos instalados para desinstalar. Não precisa de administrador, e contas e sessões continuam onde estão.\n\n" +
                  "Sim: instala agora e abre pela instalação.\nNão: abre desta pasta e não pergunta de novo.";
            DialogResult answer = MessageBox.Show(text, "Instalar o Nexo PokeBot", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (answer == DialogResult.Cancel) return true;
            if (answer == DialogResult.No)
            {
                try { File.WriteAllText(Path.Combine(root, SkipMarker), "1"); } catch { }
                return false;
            }
            return Run(root);
        }

        /// <summary>Instala ou atualiza a cópia de <paramref name="source"/> e abre pela instalação.</summary>
        public static bool Run(string source)
        {
            if (string.IsNullOrEmpty(source))
            {
                SplashError.Show("Não achei os arquivos do Nexo PokeBot ao lado deste .exe. Extraia o ZIP inteiro e tente de novo.", "Nexo PokeBot", "");
                return true;
            }
            InstallForm form = new InstallForm(source);
            Application.Run(form);
            if (form.Error != null)
            {
                SplashError.Show("A instalação não terminou: " + form.Error + "\n\nVocê pode abrir o Nexo PokeBot direto da pasta extraída.", "Nexo PokeBot", ReadVersion(source));
                return false;
            }
            try
            {
                Process.Start(new ProcessStartInfo { FileName = Path.Combine(InstallDir, ExeName), WorkingDirectory = InstallDir, UseShellExecute = false });
            }
            catch (Exception ex)
            {
                SplashError.Show("Instalado, mas não abriu: " + ex.Message, "Nexo PokeBot", ReadVersion(source));
            }
            return true;
        }

        /// <summary>O que falta na pasta de origem para ela virar uma instalação que abre, ou null.</summary>
        internal static string MissingIn(string source)
        {
            string[] needed = { "package.json", "src\\electron\\main.mjs", "src\\headless\\gui-server.mjs", ExeName };
            foreach (string rel in needed)
            {
                if (!File.Exists(Path.Combine(source, rel))) return rel;
            }
            string dist = Path.Combine(source, BootGuard.ElectronDistSub);
            foreach (string name in new string[] { "Nexo PokeBot.exe", "electron.exe" })
            {
                FileInfo fi = new FileInfo(Path.Combine(dist, name));
                if (fi.Exists && fi.Length > 50L * 1024 * 1024) return null;
            }
            return BootGuard.ElectronDistSub + "\\Nexo PokeBot.exe";
        }

        private static bool RunsFrom(string dir)
        {
            string prefix = dir.TrimEnd('\\') + "\\";
            bool found = false;
            foreach (Process pr in Process.GetProcesses())
            {
                try
                {
                    string fn = pr.MainModule.FileName;
                    if (!string.IsNullOrEmpty(fn) && fn.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) found = true;
                }
                catch { }
                finally { pr.Dispose(); }
            }
            return found;
        }

        /// <summary>Pede ao Hub instalado que salve e feche (até 8 s). O que sobrar fica para o KillFrom.</summary>
        private static void AskToQuit(string dir)
        {
            try
            {
                string dist = Path.Combine(dir, BootGuard.ElectronDistSub);
                string exe = Path.Combine(dist, "Nexo PokeBot.exe");
                string main = Path.Combine(dir, "src\\electron\\main.mjs");
                if (!RunsFrom(dist) || !File.Exists(exe) || !File.Exists(main)) return;
                // Versões antes da 1.0.57 não conhecem o pedido
                if (File.ReadAllText(main, Encoding.UTF8).IndexOf("--nexo-quit", StringComparison.Ordinal) < 0) return;
                using (Process.Start(new ProcessStartInfo { FileName = exe, Arguments = "\"" + main + "\" --nexo-quit", WorkingDirectory = dir, UseShellExecute = false })) { }
                for (int i = 0; i < 16; i++)
                {
                    Thread.Sleep(500);
                    if (!RunsFrom(dist)) return;
                }
            }
            catch { }
        }

        private static void KillFrom(string dir)
        {
            AskToQuit(dir);
            string prefix = dir.TrimEnd('\\') + "\\";
            int self = Process.GetCurrentProcess().Id;
            foreach (Process pr in Process.GetProcesses())
            {
                try
                {
                    if (pr.Id == self) continue;
                    string fn = pr.MainModule.FileName;
                    if (!string.IsNullOrEmpty(fn) && fn.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) pr.Kill();
                }
                catch { }
                finally { pr.Dispose(); }
            }
        }

        /// <summary>Trabalho pesado da instalação (thread de fundo). Devolve null ou a mensagem de erro.</summary>
        internal static string DoInstall(string source, Action<string> report)
        {
            string target = InstallDir;
            try
            {
                // /MIR apaga do destino o que falta na origem: uma origem incompleta destruiria a instalação boa
                string missing = MissingIn(source);
                if (missing != null) return "o ZIP não foi extraído por inteiro (falta " + missing + "). Extraia de novo e tente outra vez";
                report("Fechando uma cópia instalada que esteja aberta");
                if (Directory.Exists(target)) { KillFrom(target); Thread.Sleep(800); }
                Directory.CreateDirectory(target);

                report("Copiando os arquivos (pode levar um minuto)");
                ProcessStartInfo si = new ProcessStartInfo
                {
                    FileName = "robocopy.exe",
                    // .pokebot-* (sessões e estado local) e .git nunca entram nem saem da instalação
                    Arguments = "\"" + source.TrimEnd('\\') + "\" \"" + target + "\" /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS /NC /NS " +
                                "/XD .git .pokebot-* /XF .pokebot-* .env .env.* *.log",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                using (Process p = Process.Start(si))
                {
                    p.WaitForExit();
                    if (p.ExitCode >= 8) return "a cópia dos arquivos falhou (robocopy " + p.ExitCode + ")";
                }
                string exe = Path.Combine(target, ExeName);
                if (!File.Exists(exe)) return "o " + ExeName + " não chegou na pasta de instalação";

                if (ShellIntegration)
                {
                    report("Criando os atalhos");
                    CreateShortcut(Path.Combine(ShortcutFolder(Environment.SpecialFolder.DesktopDirectory), ShortcutName), exe, target);
                    CreateShortcut(Path.Combine(ShortcutFolder(Environment.SpecialFolder.Programs), ShortcutName), exe, target);
                    report("Registrando em Aplicativos instalados");
                    Register(target, exe, ReadVersion(target));
                }
                report("Pronto. Abrindo o Nexo PokeBot");
                return null;
            }
            catch (Exception ex)
            {
                return ex.Message;
            }
        }

        /// <summary>Pasta do atalho; NEXO_SHORTCUT_DIR desvia para uma pasta de teste.</summary>
        private static string ShortcutFolder(Environment.SpecialFolder f)
        {
            string over = Environment.GetEnvironmentVariable("NEXO_SHORTCUT_DIR");
            if (string.IsNullOrEmpty(over)) return Environment.GetFolderPath(f);
            string dir = Path.Combine(over, f == Environment.SpecialFolder.Programs ? "Programs" : "Desktop");
            Directory.CreateDirectory(dir);
            return dir;
        }

        private static bool IsInside(string path, string dir)
        {
            try { return Path.GetFullPath(path).StartsWith(Path.GetFullPath(dir).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        /// <summary>Alvo de um .lnk existente, ou null quando não existe ou não dá para ler.</summary>
        private static string ShortcutTarget(string lnkPath)
        {
            if (!File.Exists(lnkPath)) return null;
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(t);
            try
            {
                object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                string to = Convert.ToString(lnk.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, lnk, null));
                Marshal.FinalReleaseComObject(lnk);
                return to ?? "";
            }
            catch { return ""; }
            finally { Marshal.FinalReleaseComObject(shell); }
        }

        private static void CreateShortcut(string lnkPath, string exe, string workDir)
        {
            // Não troca um atalho do usuário que aponta para outra cópia que ainda existe
            string current = ShortcutTarget(lnkPath);
            if (!string.IsNullOrEmpty(current) && !IsInside(current, workDir) && File.Exists(current)) return;
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(t);
            try
            {
                object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                Type lt = lnk.GetType();
                lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { exe });
                lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { workDir });
                lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { exe + ",0" });
                lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "Nexo PokeBot: hub multi-contas do PokeIdle" });
                lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
                Marshal.FinalReleaseComObject(lnk);
            }
            finally { Marshal.FinalReleaseComObject(shell); }
        }

        private static void Register(string target, string exe, string version)
        {
            using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                if (k == null) return;
                k.SetValue("DisplayName", "Nexo PokeBot");
                k.SetValue("DisplayVersion", version ?? "");
                k.SetValue("Publisher", "Nexo PokeBot");
                k.SetValue("DisplayIcon", exe + ",0");
                k.SetValue("InstallLocation", target);
                k.SetValue("UninstallString", "\"" + exe + "\" --uninstall");
                k.SetValue("URLInfoAbout", "https://github.com/felipegakkeku/nexo-pokebot");
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("NoModify", 1, Microsoft.Win32.RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, Microsoft.Win32.RegistryValueKind.DWord);
            }
        }

        /// <summary>Atualiza a versão mostrada em Aplicativos instalados (o update troca os arquivos no lugar).</summary>
        public static void RefreshRegisteredVersion(string root)
        {
            try
            {
                if (string.IsNullOrEmpty(root) || !SamePath(root, InstallDir) || !ShellIntegration) return;
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(UninstallKey, true))
                {
                    if (k == null) return;
                    string v = ReadVersion(root);
                    if (!string.IsNullOrEmpty(v) && !string.Equals(Convert.ToString(k.GetValue("DisplayVersion")), v)) k.SetValue("DisplayVersion", v);
                }
            }
            catch { }
        }

        /// <summary>Desinstala: atalhos, entrada no registro e a pasta do programa. Os dados ficam.</summary>
        public static void Uninstall()
        {
            string target = InstallDir;
            string exe = Path.Combine(target, ExeName);
            // Só apaga uma pasta que é de fato a instalação (tem o launcher e não é checkout de desenvolvimento)
            bool safe = File.Exists(exe) && !Directory.Exists(Path.Combine(target, ".git")) && Path.GetFullPath(target).Length > 12;
            DialogResult ok = MessageBox.Show(
                "Desinstalar o Nexo PokeBot?\n\nSaem os arquivos do programa (" + target + "), os atalhos e a entrada em Aplicativos instalados.\n\n" +
                "Suas contas, sessões e histórico ficam em " + DataDir + ". Apague essa pasta depois se quiser remover tudo.",
                "Desinstalar o Nexo PokeBot", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (ok != DialogResult.Yes) return;
            KillFrom(target);
            if (ShellIntegration)
            {
                foreach (Environment.SpecialFolder f in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
                {
                    // Só o atalho desta instalação; um atalho de outra cópia do usuário fica
                    string lnk = Path.Combine(ShortcutFolder(f), ShortcutName);
                    string to = ShortcutTarget(lnk);
                    if (to != null && IsInside(to, target)) { try { File.Delete(lnk); } catch { } }
                }
                try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
            }
            if (!safe) return;
            // O .exe em uso não se apaga sozinho: um cmd oculto remove a pasta depois que este processo sair
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + target + "\"",
                    WorkingDirectory = Path.GetTempPath(),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                });
            }
            catch { }
        }
    }

    /// <summary>Janela de progresso da instalação, no mesmo visual do splash.</summary>
    internal sealed class InstallForm : SplashWindow
    {
        private const string Detail = "Instalando o Nexo PokeBot neste computador.";
        public string Error;

        public InstallForm(string source) : base(Installer.ReadVersion(source))
        {
            Text = "Instalando o Nexo PokeBot";
            Place();
            SetView(SplashState.Open, "Preparando a instalação", Detail);
            StartSteps(5, 0); // fechar a cópia aberta, copiar, atalhos, registro, pronto
            int started = 0;
            Shown += delegate
            {
                Thread worker = new Thread(delegate ()
                {
                    string err = Installer.DoInstall(source, delegate (string s)
                    {
                        try { BeginInvoke(new MethodInvoker(delegate { SetView(SplashState.Open, s, Detail); Reach(s.StartsWith("Pronto", StringComparison.Ordinal) ? 5 : started++); })); } catch { }
                    });
                    try { BeginInvoke(new MethodInvoker(delegate { Error = err; Close(); })); } catch { }
                });
                worker.IsBackground = true;
                worker.Start();
            };
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
            }
            catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool legacyMode = Array.IndexOf(args, "--legacy") >= 0;
            bool ecoMode = Array.IndexOf(args, "--eco") >= 0;
            bool extMode = Array.IndexOf(args, "--extensions") >= 0;
            bool updateMode = Array.IndexOf(args, "--update") >= 0;
            int account = 1;
            int accountIndex = Array.IndexOf(args, "--account");
            if (accountIndex >= 0 && (accountIndex + 1 >= args.Length ||
                !int.TryParse(args[accountIndex + 1], out account) || account < 1 || account > 4))
            {
                MessageBox.Show("Use --account com um número de 1 a 4.");
                return;
            }
            if (Array.IndexOf(args, "--uninstall") >= 0)
            {
                Installer.Uninstall();
                return;
            }
            if (Array.IndexOf(args, "--install") >= 0)
            {
                Installer.Run(PokeBotMainForm.FindProjectRoot());
                return;
            }
            if (updateMode)
            {
                string updErr;
                if (!PokeBotMainForm.TryRunSelfUpdate(out updErr) && !string.IsNullOrEmpty(updErr))
                {
                    SplashError.Show(updErr, "Nexo PokeBot - Atualização", Installer.ReadVersion(PokeBotMainForm.FindProjectRoot() ?? ""));
                }
                return;
            }
            if (ecoMode && PokeBotMainForm.TryLaunchEcoDaemon())
            {
                return;
            }
            if (!legacyMode && !extMode && accountIndex < 0)
            {
                string hubError;
                long launchAt = BootGuard.NowMs();
                // Lê o período de teste antes do Electron subir (o boot mexe nos arquivos .pokebot-* da pasta)
                // Update cortado no meio pode deixar a pasta irreconhecível: aí vale a pasta deste .exe
                string bootRoot = PokeBotMainForm.FindProjectRoot();
                if (string.IsNullOrEmpty(bootRoot)) bootRoot = Application.StartupPath;
                BootGuard.Probation pending = BootGuard.ReadProbation(bootRoot);
                // Pasta solta (ZIP extraído): oferece instalar; num update em teste não pergunta nada
                if (pending == null && Installer.MaybeOffer(PokeBotMainForm.FindProjectRoot())) return;
                Installer.RefreshRegisteredVersion(PokeBotMainForm.FindProjectRoot());
                launchAt = BootGuard.NowMs();
                if (PokeBotMainForm.TryLaunchElectronHub(out hubError))
                {
                    // Splash enquanto o Hub sobe; depois de um update, também decide se a versão nova fica.
                    try { Application.Run(new LaunchSplash(PokeBotMainForm.LastHubRoot, PokeBotMainForm.LastHubProcess, launchAt, pending)); }
                    catch { }
                    return;
                }
                if (pending != null)
                {
                    // A versão nova nem iniciou: sem processo, o splash já devolve a anterior e abre
                    Application.Run(new LaunchSplash(bootRoot, null, launchAt, pending));
                    return;
                }
                if (!string.IsNullOrEmpty(hubError))
                {
                    SplashError.Show(hubError + "\n\n(Para abrir o painel clássico antigo, use --legacy.)", "Nexo PokeBot", Installer.ReadVersion(bootRoot));
                    return;
                }
            }
            if (extMode)
            {
                PokeBotMainForm.OpenExtensions(account);
                return;
            }
            Application.Run(new PokeBotMainForm(account));
        }
    }
}
