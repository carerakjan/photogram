import bpy
import struct
import os

PLY_PATH = "/data/output/model.ply"
PNG_PATH = "/data/output/model.png"
OBJ_PATH = "/data/output/model.obj"

print("====================================")
print(" Loading PLY (binary):", PLY_PATH)
print("====================================")

# --------------------------------------------------------------------
# 1. Read header
# --------------------------------------------------------------------
with open(PLY_PATH, "rb") as f:
    header = []
    while True:
        line = f.readline().decode(errors="ignore").strip()
        header.append(line)
        if line == "end_header":
            break

num_vertices = 0
num_faces = 0

for h in header:
    if h.startswith("element vertex"):
        num_vertices = int(h.split()[-1])
    if h.startswith("element face"):
        num_faces = int(h.split()[-1])

print("Vertices:", num_vertices)
print("Faces:", num_faces)

# --------------------------------------------------------------------
# 2. Load vertices (3 floats)
# --------------------------------------------------------------------
vertices = []
with open(PLY_PATH, "rb") as f:
    start = f.read().find(b"end_header") + len("end_header") + 1
    f.seek(start)

    for _ in range(num_vertices):
        x, y, z = struct.unpack("<fff", f.read(12))
        vertices.append((x, y, z))

# --------------------------------------------------------------------
# 3. Load faces (NO UV PARSING!)
# --------------------------------------------------------------------
faces = []

with open(PLY_PATH, "rb") as f:
    start = f.read().find(b"end_header") + len("end_header") + 1
    f.seek(start + num_vertices * 12)

    for _ in range(num_faces):
        raw = f.read(1)
        if not raw:
            break  # reached valid EOF
        vcount = struct.unpack("<B", raw)[0]

        # vertex indices
        idx = struct.unpack("<" + "I" * vcount, f.read(4 * vcount))
        faces.append(idx)

        # skip UV data (8 bytes per vertex) IF present
        f.read(8 * vcount)

print("Loaded faces:", len(faces))

# --------------------------------------------------------------------
# 4. Build mesh
# --------------------------------------------------------------------
print("Creating Blender mesh...")

mesh = bpy.data.meshes.new("Mesh")
mesh.from_pydata(vertices, [], faces)
mesh.update()

# --------------------------------------------------------------------
# 5. Load texture (material)
# --------------------------------------------------------------------
if os.path.exists(PNG_PATH):
    print("Assigning texture:", PNG_PATH)

    mat = bpy.data.materials.new(name="TextureMaterial")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links

    tex_image_node = nodes.new("ShaderNodeTexImage")
    tex_image_node.image = bpy.data.images.load(PNG_PATH)

    bsdf = nodes["Principled BSDF"]
    links.new(tex_image_node.outputs["Color"], bsdf.inputs["Base Color"])

    mesh.materials.append(mat)
else:
    print("⚠ Texture PNG not found:", PNG_PATH)

# --------------------------------------------------------------------
# 6. Export OBJ
# --------------------------------------------------------------------
bpy.ops.wm.obj_export(
    filepath=OBJ_PATH,
    export_materials=True,
    export_normals=True,
    export_uv=False   # No UV in mesh
)

print("====================================")
print("   ✔ OBJ exported:", OBJ_PATH)
print("====================================")
