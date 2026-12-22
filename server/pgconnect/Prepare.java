import com.googlecode.d2j.dex.Dex2jar;
import com.googlecode.d2j.reader.DexFileReader;
import com.googlecode.d2j.visitors.*;
import java.nio.file.*;
import java.util.zip.ZipFile;

class Prepare {
    static boolean needed(String name) {
        return name.startsWith("Lcom/tencent/pgconnect/") && !name.contains("/trpc/protocol/")
            || name.startsWith("Lcom/tencent/connect/pg/")
            || name.startsWith("Lcom/tencent/connect/PGLongConnectionHelper")
            || name.startsWith("Lcom/tencent/connect/PGSimpleAccess")
            || name.equals("Lcom/tencent/c/b/a;");
    }

    public static void main(String[] args) throws Exception {
        try (var apk = new ZipFile(args[0])) {
            for (int i : new int[]{2, 7}) {
                var input = apk.getInputStream(apk.getEntry("classes" + i + ".dex"));
                var reader = new DexFileReader(input) {
                    @Override public void accept(DexFileVisitor visitor, int options) {
                        super.accept(new DexFileVisitor(visitor) {
                            @Override public DexClassVisitor visit(int access, String name, String parent, String[] interfaces) {
                                return needed(name) ? super.visit(access, name, parent, interfaces) : null;
                            }
                        }, options);
                    }
                };
                Dex2jar.from(reader).skipDebug().to(Path.of(args[i == 2 ? 1 : 2]));
            }
        }
    }
}
