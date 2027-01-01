import org.omegat.core.segmentation.Segmenter;
import org.omegat.core.segmentation.SRX;
import org.omegat.util.Language;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/**
 * Dump OmegaT 6.1.1's Arabic sentence segmentation for AraSeg dev texts.
 *
 * Input  (args[0]): TSV "docId\ttext" (the dataset `text` field verbatim;
 *                   paragraph breaks are literal \n characters).
 * Output (args[1]): TSV "docId\tseg1<US>seg2<US>..." where <US> is \u001F.
 *                   Paragraph markers are emitted as literal "\n" segments
 *                   so the scorer-side mapper can credit paragraph-end
 *                   boundaries exactly like the other baselines.
 *
 * Uses OmegaT's DEFAULT segmentation configuration (SRX.getDefault(),
 * no custom rules) with language "ar" — i.e. what a real OmegaT user gets.
 */
public class OmegaTDump {
  public static void main(String[] args) throws Exception {
    List<String> lines = Files.readAllLines(Paths.get(args[0]), StandardCharsets.UTF_8);
    Writer w = new OutputStreamWriter(new FileOutputStream(args[1]), StandardCharsets.UTF_8);
    SRX srx = SRX.getDefault();
    Language ar = new Language("ar");
    for (String line : lines) {
      if (line.isEmpty()) continue;
      int rs = line.indexOf('\u001E');
      if (rs < 0) continue;
      String docId = line.substring(0, rs);
      String text = line.substring(rs + 1).replace('\u0001', '\n');
      String[] paras = text.split("\n", -1);
      List<String> parts = new ArrayList<>();
      boolean any = false;
      for (int p = 0; p < paras.length; p++) {
        String para = paras[p];
        if (!para.trim().isEmpty()) {
          Segmenter seg = new Segmenter(srx);
          List<StringBuilder> spaces = new ArrayList<>();
          List<org.omegat.core.segmentation.Rule> rules = new ArrayList<>();
          List<String> segs = seg.segment(ar, para, spaces, rules);
          for (String s : segs) {
            if (!s.trim().isEmpty()) parts.add(s);
          }
          any = true;
        }
        if (p < paras.length - 1) {
          parts.add("\u0001"); // paragraph-break marker (placeholder; no real newline)
        }
      }
      if (!any) continue;
      w.write(docId);
      w.write('\t');
      w.write(String.join("\u001F", parts));
      w.write('\n');
    }
    w.flush();
    w.close();
  }
}
