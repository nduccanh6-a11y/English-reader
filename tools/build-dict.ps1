# Chuyen tu dien FVDP (anhviet109K.txt) sang dinh dang gon data/dict.tsv
# Moi dong: tu <TAB> phien am <TAB> nhom1|nhom2...  ; nhom = tuloai~nghia1~nghia2...
# Thanh ngu (dong bat dau bang "!") duoc them thanh muc rieng neu chua co.
# Cach dung: powershell -ExecutionPolicy Bypass -File tools\build-dict.ps1 -Source <duong dan anhviet109K.txt>
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [string]$Out = "",
  [int]$MaxMeanings = 4,
  [int]$MaxGroups = 5
)

$code = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

public class Entry {
  public string Word; public string Ipa = "";
  public List<KeyValuePair<string, List<string>>> Groups = new List<KeyValuePair<string, List<string>>>();
  public bool Idiom;
}

public static class DictBuilder {
  static string Clean(string s) {
    s = s.Replace("\t", " ").Replace("|", "/").Replace("~", "-");
    s = Regex.Replace(s, @"\s+", " ").Trim();
    return s;
  }

  static void AddMeaning(Entry e, string pos, string m, int maxM) {
    if (e == null) return;
    List<string> list = null;
    foreach (var g in e.Groups) if (g.Key == pos) { list = g.Value; }
    if (list == null) { list = new List<string>(); e.Groups.Add(new KeyValuePair<string, List<string>>(pos, list)); }
    if (m != null && list.Count < maxM) {
      if (m.Length > 140) m = m.Substring(0, 137) + "...";
      list.Add(m);
    }
  }

  static string NormIdiom(string s) {
    s = s.ToLowerInvariant().Trim();
    s = Regex.Replace(s, @"^(to|a|an|the)\s+", "");
    s = s.Replace("_", " ");
    s = Regex.Replace(s, @"\s+", " ");
    return s;
  }

  public static int Build(string src, string outPath, int maxM, int maxG) {
    var text = File.ReadAllText(src, Encoding.UTF8);
    var lines = text.Replace("\r\n", "\n").Replace("\r", "\n").Split('\n');
    var entries = new Dictionary<string, Entry>();
    var order = new List<string>();
    var idioms = new Dictionary<string, Entry>();
    var idiomOrder = new List<string>();

    Entry cur = null; string pos = ""; Entry idiom = null;

    foreach (var raw in lines) {
      if (raw.Length == 0) continue;
      char c = raw[0];
      string rest = raw.Substring(1).Trim();
      if (c == '@') {
        idiom = null; pos = "";
        string w = rest, ipa = "";
        int k = rest.IndexOf(" /");
        if (k > 0) { w = rest.Substring(0, k); ipa = rest.Substring(k + 2).TrimEnd('/', ' '); }
        w = Clean(w.Replace("_", " "));
        if (w.Length == 0) { cur = null; continue; }
        string key = w.ToLowerInvariant();
        Entry e;
        if (!entries.TryGetValue(key, out e)) {
          e = new Entry { Word = w, Ipa = Clean(ipa) };
          entries[key] = e; order.Add(key);
        } else if (e.Ipa.Length == 0) e.Ipa = Clean(ipa);
        cur = e;
      } else if (c == '*') {
        idiom = null;
        pos = Clean(rest);
        AddMeaning(cur, pos, null, maxM);
      } else if (c == '-') {
        string m = Clean(rest);
        if (m.Length == 0) continue;
        if (idiom != null) AddMeaning(idiom, "thành ngữ", m, 3);
        else AddMeaning(cur, pos, m, maxM);
      } else if (c == '!') {
        string phrase = Clean(rest);
        string key = NormIdiom(phrase);
        if (key.Length < 3 || key.IndexOf(' ') < 0) { idiom = null; continue; }
        if (!idioms.TryGetValue(key, out idiom)) {
          idiom = new Entry { Word = phrase.Replace("_", " "), Idiom = true };
          idioms[key] = idiom; idiomOrder.Add(key);
        } else if (idiom.Groups.Count > 0 && idiom.Groups[0].Value.Count >= 3) {
          idiom = null; // da du nghia
        }
      }
      // '=' (vi du), '+' ... bo qua de file gon
    }

    int n = 0;
    using (var sw = new StreamWriter(outPath, false, new UTF8Encoding(false))) {
      sw.NewLine = "\n";
      Action<string, Entry> write = (key, e) => {
        var sb = new StringBuilder();
        int g = 0;
        foreach (var grp in e.Groups) {
          if (g >= maxG) break;
          if (grp.Value.Count == 0 && grp.Key.Length == 0) continue;
          if (sb.Length > 0) sb.Append('|');
          sb.Append(grp.Key);
          foreach (var m in grp.Value) { sb.Append('~'); sb.Append(m); }
          g++;
        }
        if (sb.Length == 0) return;
        sw.Write(key == e.Word.ToLowerInvariant() ? e.Word : key);
        sw.Write('\t'); sw.Write(e.Ipa); sw.Write('\t'); sw.Write(sb.ToString()); sw.Write('\n');
        n++;
      };
      foreach (var k in order) write(k, entries[k]);
      foreach (var k in idiomOrder) {
        if (entries.ContainsKey(k)) continue;
        var e = idioms[k];
        if (e.Groups.Count == 0) continue;
        e.Word = k;
        write(k, e);
      }
    }
    return n;
  }
}
"@

if (-not $Out) { $Out = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "..\data\dict.tsv" }
Add-Type -TypeDefinition $code -Language CSharp
$outFull = [IO.Path]::GetFullPath($Out)
New-Item -ItemType Directory -Force (Split-Path $outFull) | Out-Null
$count = [DictBuilder]::Build((Resolve-Path $Source).Path, $outFull, $MaxMeanings, $MaxGroups)
"Da ghi $count muc vao $outFull ({0:N1} MB)" -f ((Get-Item $outFull).Length / 1MB)
