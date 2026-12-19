<#
.SYNOPSIS
  Photogram pipeline for Windows (PowerShell + Docker Desktop with WSL2 + NVIDIA GPU).

.DESCRIPTION
  video -> frames (ffmpeg in Docker) -> COLMAP (colmap/colmap, CUDA) -> OpenMVS (Docker) -> workspace\output\model.obj

  The project folder (where this script lives) is mounted into containers as /data,
  the same way as:  docker run --rm --gpus all -v "C:\colmap_project:/data" colmap/colmap:latest colmap ...

  If the project lives inside WSL (\\wsl$\<distro>\... or \\wsl.localhost\<distro>\...),
  the script forwards the command to the bash scripts inside WSL (faster disk I/O).

.EXAMPLE
  .\photogram.ps1 setup
  .\photogram.ps1 all input\video\boat.mp4
  .\photogram.ps1 frames input\video\boat.mp4 -Factor 4
  .\photogram.ps1 colmap
  .\photogram.ps1 colmap -Cpu
  .\photogram.ps1 masks              (mask UI: SAM 2 in the browser, http://localhost:8765)
  .\photogram.ps1 viewer             (3D viewer / editor, http://localhost:8080)
  .\photogram.ps1 openmvs -MaskPath workspace\masks
  .\photogram.ps1 txt
  .\photogram.ps1 gpu
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0, Mandatory = $true)]
    [ValidateSet('setup', 'gpu', 'frames', 'colmap', 'txt', 'masks', 'openmvs', 'viewer', 'all')]
    [string]$Command,

    [Parameter(Position = 1)]
    [string]$Video,

    # Optional: folder with data (input\, workspace\) if it is not next to this script.
    # Empty by default = the folder where photogram.ps1 lives.
    [string]$ProjectDir = $env:PROJECT_DIR,

    [switch]$Cpu,                       # run COLMAP without GPU
    [int]$Factor = 0,                   # take every N-th frame (0 = auto)
    [string]$CameraModel = 'OPENCV',
    [int]$MaxImageSize = 4096,
    [int]$SeqOverlap = 15,
    [switch]$NoQuadraticOverlap,        # match only neighbours (symmetric objects give false long-range pairs)
    [int]$TwoViewMinInliers = 15,       # min inliers for a verified pair (100 split the car model into 3; keep 15)
    [int]$MinNumMatches = 15,
    [ValidateSet('incremental', 'global')]
    [string]$Mapper = 'incremental',   # global = global SfM (rotation averaging, all poses at once)
    [switch]$PairFilter,                # drop long-range pairs that disagree with neighbour-pair orientations (needs Node.js)
    [int]$PairFilterMaxDeg = 30,
    [switch]$LoopClosure,               # second pass: match orbit-to-orbit pairs found from first-pass poses, filter, re-map
    [ValidateSet('short', 'firstpass')]
    [string]$LoopRef = 'short',         # loop-pair filter reference: short = neighbour-chain rotation averaging (old);
                                        # firstpass = first-pass mapper poses (no chain drift on long videos)
    [switch]$NoAlignUp,                 # keep COLMAP's arbitrary orientation (default: up = +Y from camera orientation)
    [int]$DenseResLevel = 1,
    [int]$RefineResLevel = 2,
    [int]$MaxFaceArea = 64,
    [switch]$SkipRefine,
    [ValidateSet('scene', 'mesh')]
    [string]$OpenMvsFrom = 'scene',     # mesh = start at ReconstructMesh, reuse scene_dense.mvs
    [double]$MeshMinPointDist = 2.5,    # ReconstructMesh --min-point-distance (px); higher = fewer points, less RAM
    [switch]$MeshFreeSpace,             # ReconstructMesh --free-space-support: weakly supported surfaces (glossy roof) don't cave in
    [switch]$NoMeshCleanup,             # keep floating fragments (baseline for A/B)
    [double]$CleanMinRatio = 1.0,       # keep components with >= ratio * faces of the largest (1.0 = largest only)
    [string]$MaskPath = '',             # folder under the project with <frame>.mask.png (255 = object) for DensifyPointCloud, e.g. workspace\masks
    [switch]$NoSaveRun,                # do not copy the result to workspace\runs\ (A/B history)
    [string]$RunTag = $env:RUN_TAG,     # label in the run folder name, e.g. object name (kuga, boat1)

    [string]$ColmapImage = $(if ($env:COLMAP_IMAGE) { $env:COLMAP_IMAGE } else { 'colmap/colmap:latest' }),
    [string]$OpenMvsImage = $(if ($env:OPENMVS_IMAGE) { $env:OPENMVS_IMAGE } else { '' }),  # default: openmvs:cuda, or openmvs:stable with -Cpu
    [string]$FfmpegImage = $(if ($env:FFMPEG_IMAGE) { $env:FFMPEG_IMAGE } else { 'jrottenberg/ffmpeg:9.1-ubuntu2404' }),
    [string]$MaskImage = $(if ($env:MASK_IMAGE) { $env:MASK_IMAGE } else { 'ultralytics/ultralytics:latest' }),
    [int]$MaskPort = 8765,              # mask UI: http://localhost:<port>
    [string]$ViewerImage = $(if ($env:VIEWER_IMAGE) { $env:VIEWER_IMAGE } else { 'nginx:alpine' }),
    [int]$ViewerPort = 8080             # viewer: http://localhost:<port>
)

$ErrorActionPreference = 'Stop'
$ScriptLine = $MyInvocation.Line
$RepoRoot = $PSScriptRoot
if ($ProjectDir) {
    New-Item -ItemType Directory -Force -Path $ProjectDir | Out-Null
    $Root = (Resolve-Path $ProjectDir).Path.TrimEnd('\')
} else {
    $Root = $RepoRoot
}
$UseGpu = -not $Cpu
# Invariant culture: with a Ukrainian locale 0.2 would otherwise become "0,2".
$CleanRatioStr = $CleanMinRatio.ToString([Globalization.CultureInfo]::InvariantCulture)
$MeshMinPointDistStr = $MeshMinPointDist.ToString([Globalization.CultureInfo]::InvariantCulture)
$GpuArgs = @()
if ($UseGpu) { $GpuArgs = @('--gpus', 'all') }
# OpenMVS built with CUDA (DensifyPointCloud on GPU) unless -Cpu.
if (-not $OpenMvsImage) { $OpenMvsImage = $(if ($UseGpu) { 'openmvs:cuda' } else { 'openmvs:stable' }) }

function Banner([string]$Text) {
    Write-Host '==============================================='
    Write-Host "  $Text"
    Write-Host '==============================================='
}

# ---------------------------------------------------------------------------
# Project inside WSL -> forward to bash scripts
# ---------------------------------------------------------------------------
if ($RepoRoot -match '^\\\\wsl(\$|\.localhost)\\([^\\]+)\\(.*)$') {
    $distro = $Matches[2]
    $linuxRoot = '/' + ($Matches[3] -replace '\\', '/')
    $map = @{ setup = '0_build_docker_images.sh'; frames = '1_extract_frames.sh'; colmap = '2_run_colmap.sh';
              txt = '3_convert_bin_to_txt.sh'; openmvs = '4_run_openmvs.sh'; all = 'run_all.sh'; masks = 'mask_ui.sh'; viewer = 'run_viewer.sh' }
    if ($Command -eq 'gpu') {
        & docker run --rm --gpus all $ColmapImage nvidia-smi
        exit $LASTEXITCODE
    }
    $envs = @("USE_GPU=$([int]$UseGpu)", "CAMERA_MODEL=$CameraModel", "MAX_IMAGE_SIZE=$MaxImageSize",
              "SEQ_OVERLAP=$SeqOverlap", "ALIGN_UP=$([int](-not $NoAlignUp))","QUADRATIC_OVERLAP=$([int](-not $NoQuadraticOverlap))", "TWO_VIEW_MIN_INLIERS=$TwoViewMinInliers","MIN_NUM_MATCHES=$MinNumMatches", "MAPPER=$Mapper", "PAIR_FILTER=$([int][bool]$PairFilter)", "PAIR_FILTER_MAX_DEG=$PairFilterMaxDeg", "LOOP_CLOSURE=$([int][bool]$LoopClosure)", "LOOP_REF=$LoopRef", "SAVE_RUN=$([int](-not $NoSaveRun))", "RUN_TAG=$RunTag", "DENSE_RES_LEVEL=$DenseResLevel",
              "REFINE_RES_LEVEL=$RefineResLevel", "MAX_FACE_AREA=$MaxFaceArea", "SKIP_REFINE=$([int][bool]$SkipRefine)",
              "OPENMVS_FROM=$OpenMvsFrom", "MASK_PATH=$($MaskPath -replace '\\', '/')","MESH_MIN_POINT_DIST=$MeshMinPointDistStr",
              "MESH_FREE_SPACE=$([int][bool]$MeshFreeSpace)",
              "MESH_CLEANUP=$([int](-not $NoMeshCleanup))", "CLEAN_MIN_RATIO=$CleanRatioStr",
              "COLMAP_IMAGE=$ColmapImage", "OPENMVS_IMAGE=$OpenMvsImage", "FFMPEG_IMAGE=$FfmpegImage",
              "MASK_IMAGE=$MaskImage", "MASK_PORT=$MaskPort", "VIEWER_IMAGE=$ViewerImage", "VIEWER_PORT=$ViewerPort")
    if ($Factor -gt 0) { $envs += "FACTOR=$Factor" }
    if ($ProjectDir) {
        if ($Root -match '^\\\\wsl(\$|\.localhost)\\[^\\]+\\(.*)$') { $envs += ('PROJECT_DIR=/' + ($Matches[2] -replace '\\', '/')) }
        else { throw 'With the repo inside WSL, -ProjectDir must also be a \\wsl$\... path.' }
    }
    $bashArgs = @('env') + $envs + @('bash', "scripts/$($map[$Command])")
    if ($Video) { $bashArgs += ($Video -replace '\\', '/') }
    Write-Host "[*] Project is inside WSL ($distro), running bash scripts there..."
    & wsl.exe -d $distro --cd $linuxRoot -- @bashArgs
    exit $LASTEXITCODE
}

# ---------------------------------------------------------------------------
# Native mode: Windows path (e.g. C:\colmap_project) mounted to /data
# ---------------------------------------------------------------------------
function Invoke-Docker {
    param([string[]]$DockerArgs)
    & docker @DockerArgs
    if ($LASTEXITCODE -ne 0) { throw "docker $($DockerArgs -join ' ') failed with exit code $LASTEXITCODE" }
}

function Invoke-InProject {
    param([string[]]$ExtraArgs, [string]$Image, [string[]]$CmdArgs)
    Invoke-Docker (@('run', '--rm') + $ExtraArgs + @('-v', "${Root}:/data", '-w', '/data', $Image) + $CmdArgs)
}

function Invoke-Colmap {
    param([string[]]$CmdArgs, [switch]$NoGpu)
    $extra = @()
    if (-not $NoGpu) { $extra = $GpuArgs }
    Invoke-InProject -ExtraArgs $extra -Image $ColmapImage -CmdArgs (@('colmap') + $CmdArgs)
}

function Test-SlowMount {
    if ($Root -match '^[A-Za-z]:\\') {
        Write-Host "[i] Project is on a Windows drive ($Root). It works, but Docker reads it through"
        Write-Host '    the WSL2 file-sharing layer, which is slower for large image sets.'
        Write-Host '    Faster: keep the repo inside WSL (e.g. \\wsl$\Ubuntu\home\<user>\photogram).'
        Write-Host ''
    }
}

function Step-Gpu {
    Banner "GPU check ($ColmapImage)"
    Invoke-Docker @('run', '--rm', '--gpus', 'all', $ColmapImage, 'nvidia-smi')
}

function Step-Setup {
    Banner 'Docker images'
    Invoke-Docker @('pull', $ColmapImage)
    Invoke-Docker @('pull', $FfmpegImage)
    $buildArgs = @()
    if (-not $UseGpu) { $buildArgs = @('--build-arg', 'BASE_IMAGE=ubuntu:22.04', '--build-arg', 'USE_CUDA=OFF') }
    Invoke-Docker (@('build', '-f', (Join-Path $RepoRoot 'docker\Dockerfile.openmvs')) + $buildArgs + @('-t', $OpenMvsImage, $RepoRoot))
    if ($UseGpu) { Step-Gpu }
}

function Step-Frames {
    if (-not $Video) { throw 'Usage: .\photogram.ps1 frames input\video\<file>.mp4' }
    $videoFull = (Resolve-Path $Video).Path
    if (-not $videoFull.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Video must be inside the project folder ($Root), e.g. input\video\"
    }
    $videoRel = '/data/' + ($videoFull.Substring($Root.Length).TrimStart('\', '/') -replace '\\', '/')

    $outDir = Join-Path $Root 'input\images'
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    Get-ChildItem -Path $outDir -Filter '*.jpg' -ErrorAction SilentlyContinue | Remove-Item -Force

    Banner "Extract frames: $Video"
    $count = & docker run --rm -v "${Root}:/data" --entrypoint ffprobe $FfmpegImage `
        -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets -of csv=p=0 $videoRel
    $frames = 0
    [void][int]::TryParse((($count | Out-String) -replace '[^0-9]', ''), [ref]$frames)
    Write-Host "[*] Total frames: $frames"

    $f = $Factor
    if ($f -le 0) {
        if ($frames -gt 0 -and $frames -le 300) { $f = 1 }
        elseif ($frames -le 600) { $f = 3 }
        elseif ($frames -le 1200) { $f = 5 }
        elseif ($frames -le 2000) { $f = 8 }
        else { $f = 10 }
    }
    Write-Host "[*] Taking every $f-th frame"
    Invoke-Docker @('run', '--rm', '-v', "${Root}:/data", '--entrypoint', 'ffmpeg', $FfmpegImage,
        '-hide_banner', '-loglevel', 'error', '-i', $videoRel,
        '-vf', "select=not(mod(n\,$f))", '-fps_mode', 'vfr', '-q:v', '2', '/data/input/images/frame_%05d.jpg')
    $n = (Get-ChildItem -Path $outDir -Filter '*.jpg').Count
    Write-Host "[OK] Extracted frames: $n"
    # Recorded in workspace\frames_params.txt; the next COLMAP run copies it into its run folder.
    $ws = Join-Path $Root 'workspace'
    New-Item -ItemType Directory -Force -Path $ws | Out-Null
    $auto = if ($Factor -le 0) { ' (auto)' } else { '' }
    Write-RunParams $ws 'frames' 'frames_params.txt' @(
        "frames:   video=$Video total=$frames factor=$f$auto extracted=$n")
}

function Step-Colmap {
    $ws = Join-Path $Root 'workspace'
    $img = Join-Path $Root 'input\images'
    if (-not (Get-ChildItem -Path $img -Filter '*.jpg' -ErrorAction SilentlyContinue)) {
        throw 'No frames in input\images. Run: .\photogram.ps1 frames input\video\<file>.mp4'
    }
    Banner "COLMAP ($ColmapImage), GPU: $UseGpu, camera: $CameraModel"
    Test-SlowMount
    if ($UseGpu) { Step-Gpu }

    # COLMAP 3.12+/4.x renamed SiftExtraction/SiftMatching.{use_gpu,...} to FeatureExtraction/FeatureMatching
    # COLMAP logs to stderr; in Windows PowerShell 5.1 '2>&1' turns each stderr line into an
    # ErrorRecord, which is fatal under $ErrorActionPreference = 'Stop'. Relax it for these probes.
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $help = (& docker run --rm $ColmapImage colmap feature_extractor -h 2>&1 | Out-String)
        $mapperHelp = (& docker run --rm $ColmapImage colmap mapper -h 2>&1 | Out-String)
    } finally { $ErrorActionPreference = $prevEap }
    if ($help -match 'FeatureExtraction\.use_gpu') { $fe = 'FeatureExtraction'; $fm = 'FeatureMatching' }
    else { $fe = 'SiftExtraction'; $fm = 'SiftMatching' }
    $baGpu = @()
    if ($UseGpu -and $mapperHelp -match 'Mapper\.ba_use_gpu') { $baGpu = @('--Mapper.ba_use_gpu', '1') }
    $g = [string][int]$UseGpu

    foreach ($p in @('database.db', 'database.db-shm', 'database.db-wal', 'sparse', 'sparse_up', 'dense',
                     'pair_filter', 'pair_filter.json', 'qa_colmap.json', 'loop_pairs.txt', 'last_run.txt',
                     'sparse_firstpass')) {
        $full = Join-Path $ws $p
        if (Test-Path $full) { Remove-Item -Recurse -Force $full }
    }
    New-Item -ItemType Directory -Force -Path (Join-Path $ws 'sparse') | Out-Null

    Banner '[1/4] feature_extractor'
    Invoke-Colmap @('feature_extractor', '--database_path', '/data/workspace/database.db',
        '--image_path', '/data/input/images',
        '--ImageReader.camera_model', $CameraModel, '--ImageReader.single_camera', '1',
        "--$fe.use_gpu", $g, "--$fe.max_image_size", "$MaxImageSize")

    Banner '[2/4] sequential_matcher'
    Invoke-Colmap @('sequential_matcher', '--database_path', '/data/workspace/database.db',
        '--SequentialMatching.overlap', "$SeqOverlap",
        '--SequentialMatching.quadratic_overlap', "$([int](-not $NoQuadraticOverlap))",
        '--TwoViewGeometry.min_num_inliers', "$TwoViewMinInliers",
        '--TwoViewGeometry.compute_relative_pose', "$([int]($PairFilter -or $LoopClosure))", "--$fm.use_gpu", $g)

    $hasNode = [bool](Get-Command node -ErrorAction SilentlyContinue)
    $qaDir = Join-Path $PSScriptRoot 'scripts\qa'
    function Invoke-NodeQa([string[]]$NodeArgs) {
        $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        try {
            & node --no-warnings @NodeArgs
            if ($LASTEXITCODE -ne 0) { throw "node $($NodeArgs[0]) failed" }
        } finally { $ErrorActionPreference = $prevEap }
    }
    # Long-range pairs must agree with orientations averaged over neighbour pairs only;
    # symmetric look-alikes (front/rear) disagree by ~90-180 deg and are removed.
    function Invoke-PairFilter([string]$RefModel = '') {
        if (-not $hasNode) { Write-Host '[!] Node.js not found: pair filter skipped'; return }
        $pfJs = Join-Path $qaDir 'pair_filter.js'
        if ($RefModel) {
            # Reference = orientations of an existing model (first pass), no rotation averaging.
            Write-Host "[*] Pair filter reference: $RefModel"
            Invoke-NodeQa @($pfJs, 'apply', (Join-Path $ws 'database.db'), $RefModel, "$SeqOverlap", "$PairFilterMaxDeg")
            return
        }
        $pf = Join-Path $ws 'pair_filter'
        New-Item -ItemType Directory -Force -Path (Join-Path $pf 'rot') | Out-Null
        Invoke-NodeQa @($pfJs, 'strip', (Join-Path $ws 'database.db'), (Join-Path $pf 'short.db'), "$SeqOverlap")
        Invoke-Colmap -NoGpu @('rotation_averager', '--database_path', '/data/workspace/pair_filter/short.db',
            '--output_path', '/data/workspace/pair_filter/rot')
        Invoke-NodeQa @($pfJs, 'apply', (Join-Path $ws 'database.db'), (Join-Path $pf 'rot'), "$SeqOverlap", "$PairFilterMaxDeg")
        Remove-Item -Recurse -Force $pf
    }
    function Invoke-Mapper([string]$Label) {
        $sp = Join-Path $ws 'sparse'
        if (Test-Path $sp) { Remove-Item -Recurse -Force $sp }
        New-Item -ItemType Directory -Force -Path $sp | Out-Null
        if ($Mapper -eq 'global') {
            Banner "$Label global_mapper"
            Invoke-Colmap @('global_mapper', '--database_path', '/data/workspace/database.db',
                '--image_path', '/data/input/images', '--output_path', '/data/workspace/sparse',
                '--GlobalMapper.min_num_matches', "$MinNumMatches",
                '--GlobalMapper.gp_use_gpu', $g, '--GlobalMapper.ba_ceres_use_gpu', $g) | Out-Host
        } else {
            Banner "$Label mapper"
            Invoke-Colmap (@('mapper', '--database_path', '/data/workspace/database.db',
                '--image_path', '/data/input/images', '--output_path', '/data/workspace/sparse',
                '--Mapper.min_num_matches', "$MinNumMatches") + $baGpu) | Out-Host
        }
        $b = Get-ChildItem -Path $sp -Directory |
            Where-Object { Test-Path (Join-Path $_.FullName 'images.bin') } |
            Sort-Object { (Get-Item (Join-Path $_.FullName 'images.bin')).Length } -Descending |
            Select-Object -First 1
        if (-not $b) { throw 'COLMAP did not produce any sparse model. Try -SeqOverlap 30 or -MinNumMatches 8.' }
        return $b
    }

    if ($PairFilter) {
        Banner '[2b] Long-range pair filter'
        Invoke-PairFilter
    }

    $best = Invoke-Mapper '[3/4]'

    # Loop closure from first-pass poses: frames from different orbits taken from a similar
    # place and direction -> match -> rotation filter -> mapper again.
    if ($LoopClosure) {
        if ($hasNode) {
            Banner '[3c] Loop closure: candidates from first-pass poses'
            $pairsFile = Join-Path $ws 'loop_pairs.txt'
            Invoke-NodeQa @((Join-Path $qaDir 'loop_candidates.js'), $best.FullName, $pairsFile, "$SeqOverlap")
            if ((Test-Path $pairsFile) -and (Get-Item $pairsFile).Length -gt 1) {
                Invoke-Colmap @('matches_importer', '--database_path', '/data/workspace/database.db',
                    '--match_list_path', '/data/workspace/loop_pairs.txt', '--match_type', 'pairs',
                    '--TwoViewGeometry.min_num_inliers', "$TwoViewMinInliers",
                    '--TwoViewGeometry.compute_relative_pose', '1', "--$fm.use_gpu", $g)
                if ($LoopRef -eq 'firstpass') {
                    # Keep the first pass (the mapper clears workspace\sparse); it is the filter reference
                    # and is saved with the run for comparison.
                    $fp = Join-Path $ws 'sparse_firstpass'
                    if (Test-Path $fp) { Remove-Item -Recurse -Force $fp }
                    Copy-Item -Recurse $best.FullName $fp
                    Invoke-PairFilter $fp
                } else { Invoke-PairFilter }
                $best = Invoke-Mapper '[3c] second pass:'
            } else { Write-Host '[i] No loop candidates (orbits do not overlap); keeping the first pass.' }
        } else { Write-Host '[!] Node.js not found: loop closure skipped' }
    }
    Write-Host "[OK] Using sparse model: workspace\sparse\$($best.Name)"

    # Orientation: up = +Y. model_orientation_aligner (IMAGE-ORIENTATION) puts the vertical,
    # estimated from how the camera was held, on COLMAP's Y axis (Y down); then a 180 deg
    # rotation about X (file: scale qw qx qy qz tx ty tz) so the viewer (Y up) shows the model
    # upright for any object, with or without ground. Rotation only: dimensions unchanged.
    $undistInput = "/data/workspace/sparse/$($best.Name)"
    if (-not $NoAlignUp) {
        Banner '[3b] Align model up (+Y) by camera orientation'
        New-Item -ItemType Directory -Force -Path (Join-Path $ws 'sparse_up\aligned'), (Join-Path $ws 'sparse_up\model') | Out-Null
        $script = "set -e; colmap model_orientation_aligner --image_path /data/input/images " +
            "--input_path /data/workspace/sparse/$($best.Name) --output_path /data/workspace/sparse_up/aligned " +
            "--method IMAGE-ORIENTATION; echo '1 0 1 0 0 0 0 0' > /tmp/flip_x.txt; " +
            "colmap model_transformer --input_path /data/workspace/sparse_up/aligned " +
            "--output_path /data/workspace/sparse_up/model --transform_path /tmp/flip_x.txt"
        try {
            Invoke-InProject @() $ColmapImage @('bash', '-c', $script)
            $undistInput = '/data/workspace/sparse_up/model'
        } catch {
            Write-Host '[!] Orientation alignment failed; continuing with the original orientation.'
        }
    }

    Banner '[4/4] image_undistorter'
    Invoke-Colmap @('image_undistorter', '--image_path', '/data/input/images',
        '--input_path', $undistInput,
        '--output_path', '/data/workspace/dense', '--output_type', 'COLMAP')
    Invoke-Colmap -NoGpu @('model_analyzer', '--path', '/data/workspace/dense/sparse')
    if (Get-Command node -ErrorAction SilentlyContinue) {
        $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        try { & node --no-warnings (Join-Path $PSScriptRoot 'scripts\qa\colmap_qa.js') $ws "$SeqOverlap" }
        finally { $ErrorActionPreference = $prevEap }
    } else { Write-Host '[i] Node.js not found: trajectory QA skipped (scripts\qa\colmap_qa.js)' }
    Save-ColmapRun
    Banner 'COLMAP done: workspace\dense (images + sparse)'
}

# ---------------------------------------------------------------------------
# Run history: every COLMAP / OpenMVS result is copied to workspace\runs\ so A/B
# comparisons don't depend on someone remembering to copy it.
#   runs\<yyyyMMdd-HHmm>_colmap_<flags>[_tag]\   sparse, dense\sparse, database.db, QA, params.txt
#   ...\openmvs[_HHmm]\                           model.obj/mtl/jpg, mesh_clean.ply, logs, params.txt
# OpenMVS goes into the folder of the COLMAP run it was built from (workspace\last_run.txt).
# ---------------------------------------------------------------------------
function Write-RunParams([string]$Dest, [string]$Step, [string]$FileName = 'params.txt', [string[]]$Extra = @()) {
    $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { $commit = (& git -C $RepoRoot rev-parse --short HEAD 2>$null) } finally { $ErrorActionPreference = $prevEap }
    $dirty = ''
    $ErrorActionPreference = 'Continue'
    try { if (& git -C $RepoRoot status --porcelain --untracked-files=no 2>$null) { $dirty = ' (uncommitted changes)' } }
    finally { $ErrorActionPreference = $prevEap }
    $lines = @(
        "step:     $Step",
        "date:     $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
        "command:  $ScriptLine",
        "commit:   $commit$dirty"
    )
    # Only this step's parameters: for openmvs the COLMAP ones are in the parent run folder.
    if ($Step -eq 'frames') { $lines += $Extra }
    elseif ($Step -eq 'colmap') { $lines += @(
        "colmap:   image=$ColmapImage gpu=$UseGpu camera=$CameraModel max_image_size=$MaxImageSize seq_overlap=$SeqOverlap quadratic_overlap=$([int](-not $NoQuadraticOverlap)) two_view_min_inliers=$TwoViewMinInliers min_num_matches=$MinNumMatches mapper=$Mapper pair_filter=$([int][bool]$PairFilter) pair_filter_max_deg=$PairFilterMaxDeg loop_closure=$([int][bool]$LoopClosure) loop_ref=$LoopRef align_up=$([int](-not $NoAlignUp))") }
    else { $lines += @(
        "openmvs:  image=$OpenMvsImage from=$OpenMvsFrom dense_res=$DenseResLevel refine_res=$RefineResLevel max_face_area=$MaxFaceArea skip_refine=$([int][bool]$SkipRefine) min_point_dist=$MeshMinPointDistStr free_space=$([int][bool]$MeshFreeSpace) cleanup=$([int](-not $NoMeshCleanup)) clean_min_ratio=$CleanRatioStr mask_path=$MaskPath") }
    Set-Content -Path (Join-Path $Dest $FileName) -Value $lines -Encoding utf8
}

function Save-ColmapRun {
    if ($NoSaveRun) { return }
    $ws = Join-Path $Root 'workspace'
    $tags = @('colmap', $Mapper)
    if ($NoQuadraticOverlap) { $tags += 'noquad' }
    if ($PairFilter) { $tags += 'pf' }
    if ($LoopClosure) { $tags += 'loop' }
    if ($LoopClosure -and $LoopRef -eq 'firstpass') { $tags += 'lrfp' }
    if ($TwoViewMinInliers -ne 15) { $tags += "inl$TwoViewMinInliers" }
    if ($NoAlignUp) { $tags += 'noup' }
    if ($RunTag) { $tags += ($RunTag -replace '[^\w\-]', '_') }
    $name = "$(Get-Date -Format 'yyyyMMdd-HHmm')_$($tags -join '_')"
    $dest = Join-Path $ws "runs\$name"
    New-Item -ItemType Directory -Force -Path (Join-Path $dest 'dense') | Out-Null
    Copy-Item -Recurse (Join-Path $ws 'sparse') $dest
    Copy-Item -Recurse (Join-Path $ws 'dense\sparse') (Join-Path $dest 'dense')
    $fp = Join-Path $ws 'sparse_firstpass'   # -LoopRef firstpass: the first pass used as filter reference
    if (Test-Path $fp) { Copy-Item -Recurse $fp $dest }
    foreach ($f in @('database.db', 'qa_colmap.json', 'pair_filter.json', 'loop_pairs.txt', 'frames_params.txt')) {
        $src = Join-Path $ws $f
        if (Test-Path $src) { Copy-Item $src $dest }
    }
    Write-RunParams $dest 'colmap'
    Set-Content -Path (Join-Path $ws 'last_run.txt') -Value $name -Encoding ascii
    Write-Host "[OK] Run saved: workspace\runs\$name"
}

function Save-OpenMvsRun {
    if ($NoSaveRun) { return }
    $ws = Join-Path $Root 'workspace'
    $last = Join-Path $ws 'last_run.txt'
    $base = $null
    if (Test-Path $last) {
        $n = (Get-Content $last -TotalCount 1).Trim()
        if ($n -and (Test-Path (Join-Path $ws "runs\$n"))) { $base = Join-Path $ws "runs\$n" }
    }
    if ($base) {
        $dest = Join-Path $base 'openmvs'
        if (Test-Path $dest) { $dest = Join-Path $base "openmvs_$(Get-Date -Format 'HHmm')" }
    } else {
        $tag = if ($RunTag) { '_' + ($RunTag -replace '[^\w\-]', '_') } else { '' }
        $dest = Join-Path $ws "runs\$(Get-Date -Format 'yyyyMMdd-HHmm')_openmvs$tag"
    }
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -Recurse (Join-Path $ws 'output') $dest
    $clean = Join-Path $ws 'mvs\mesh_clean.ply'
    if (Test-Path $clean) { Copy-Item $clean $dest }
    Get-ChildItem (Join-Path $ws 'mvs') -Filter '*.log' -ErrorAction SilentlyContinue | Copy-Item -Destination $dest
    # How the masks were made (SAM 2 prompts, re-prompts, coverage): written by sam2_video_masks.py
    if ($MaskPath) {
        $mp = Join-Path (Join-Path $Root $MaskPath) 'params.txt'
        if (Test-Path $mp) { Copy-Item $mp (Join-Path $dest 'masks_params.txt') }
    }
    Write-RunParams $dest 'openmvs'
    Write-Host "[OK] Run saved: $($dest.Substring($Root.Length + 1))"
}

function Step-Txt {
    New-Item -ItemType Directory -Force -Path (Join-Path $Root 'workspace\dense\sparse_txt') | Out-Null
    Invoke-Colmap -NoGpu @('model_converter', '--input_path', '/data/workspace/dense/sparse',
        '--output_path', '/data/workspace/dense/sparse_txt', '--output_type', 'TXT')
    Write-Host '[OK] workspace\dense\sparse_txt'
}

function Step-OpenMvs {
    $ws = Join-Path $Root 'workspace'
    if (-not (Test-Path (Join-Path $ws 'dense\sparse'))) { throw 'workspace\dense\sparse not found. Run: .\photogram.ps1 colmap' }
    $fromMesh = ($OpenMvsFrom -eq 'mesh')
    if ($fromMesh -and -not (Test-Path (Join-Path $ws 'mvs\scene_dense.mvs'))) {
        throw 'workspace\mvs\scene_dense.mvs not found. Run without -OpenMvsFrom mesh.'
    }
    # With -OpenMvsFrom mesh keep workspace\mvs (reuse scene_dense.mvs), clear only output.
    $dirs = if ($fromMesh) { @('output') } else { @('mvs', 'output') }
    foreach ($p in $dirs) {
        $full = Join-Path $ws $p
        if (Test-Path $full) { Remove-Item -Recurse -Force $full }
        New-Item -ItemType Directory -Force -Path $full | Out-Null
    }
    Banner "OpenMVS ($OpenMvsImage)"
    Test-SlowMount
    $bin = '/openmvs_build/bin'
    $mvs = '/data/workspace/mvs'

    # Object masks (e.g. SAM 2): pixels with value 0 are ignored by DensifyPointCloud, so the
    # background (ground) never enters the dense cloud. Masks must match workspace\dense\images.
    $maskArgs = @()
    if ($MaskPath) {
        $maskFull = Join-Path $Root $MaskPath
        if (-not (Test-Path $maskFull)) { throw "Mask folder not found: $maskFull" }
        $nMasks = @(Get-ChildItem $maskFull -Filter '*.mask.png').Count
        $nImages = @(Get-ChildItem (Join-Path $ws 'dense\images') -File).Count
        Write-Host "[i] Masks: $nMasks in $MaskPath for $nImages images"
        if ($nMasks -lt $nImages) { Write-Host '[!] Fewer masks than images: frames without a mask are used whole.' }
        # Build the path first: inside @(...) the comma binds tighter than '+'.
        $maskInContainer = '/data/' + ($MaskPath.Trim('\', '/') -replace '\\', '/')
        $maskArgs = @('--mask-path', $maskInContainer, '--ignore-mask-label', '0')
    }
    if (-not $fromMesh) {
        Banner '[1/6] InterfaceCOLMAP'
        Invoke-InProject $GpuArgs $OpenMvsImage @("$bin/InterfaceCOLMAP", '--input-file', '/data/workspace/dense',
            '--image-folder', '/data/workspace/dense/images', '--working-folder', $mvs, '--output-file', "$mvs/scene.mvs")
        Banner '[2/6] DensifyPointCloud'
        Invoke-InProject $GpuArgs $OpenMvsImage (@("$bin/DensifyPointCloud", '--input-file', "$mvs/scene.mvs",
            '--output-file', "$mvs/scene_dense.mvs", '--working-folder', $mvs,
            '--resolution-level', "$DenseResLevel", '--min-resolution', '800', '--max-resolution', '4000') + $maskArgs)
    } else {
        Banner '[1-2/6] skipped: reusing scene_dense.mvs'
    }
    Banner '[3/6] ReconstructMesh'
    Invoke-InProject $GpuArgs $OpenMvsImage @("$bin/ReconstructMesh", '--input-file', "$mvs/scene_dense.mvs",
        '--output-file', "$mvs/mesh.mvs", '--working-folder', $mvs, '--smooth', '1',
        '--min-point-distance', $MeshMinPointDistStr, '--free-space-support', "$([int][bool]$MeshFreeSpace)")
    # Cleanup before RefineMesh: it decimates the mesh (~10x), which changes fragment connectivity.
    $meshPly = "$mvs/mesh.ply"
    if (-not $NoMeshCleanup) {
        Banner '[4/6] Mesh cleanup (largest component)'
        Invoke-InProject @('-v', "${RepoRoot}\scripts:/scripts:ro") $OpenMvsImage @('python3',
            '/scripts/lib/mesh_keep_largest.py', "$mvs/mesh.ply", "$mvs/mesh_clean.ply", $CleanRatioStr)
        $meshPly = "$mvs/mesh_clean.ply"
    }
    $texIn = "$mvs/mesh.mvs"; $texMesh = $meshPly
    if (-not $SkipRefine) {
        Banner '[5/6] RefineMesh'
        Invoke-InProject $GpuArgs $OpenMvsImage @("$bin/RefineMesh", '--input-file', "$mvs/mesh.mvs", '--mesh-file', $meshPly,
            '--output-file', "$mvs/mesh_refine.mvs", '--working-folder', $mvs,
            '--resolution-level', "$RefineResLevel", '--max-face-area', "$MaxFaceArea")
        $texIn = "$mvs/mesh_refine.mvs"; $texMesh = "$mvs/mesh_refine.ply"
    }
    Banner '[6/6] TextureMesh'
    Invoke-InProject $GpuArgs $OpenMvsImage @("$bin/TextureMesh", '--input-file', $texIn, '--mesh-file', $texMesh,
        '--output-file', '/data/workspace/output/model.obj', '--working-folder', $mvs, '--export-type', 'obj')
    Save-OpenMvsRun
    Banner 'OpenMVS done: workspace\output\model.obj'
}

# Browser apps (masker\, viewer\) are served from <app>\public\dist\bundle.js. Build it when it is
# missing or older than the sources (needs Node.js/npm on the host; without npm only a warning).
function Update-WebBuild([string]$App) {
    $dir = Join-Path $RepoRoot $App
    $bundle = Join-Path $dir 'public\dist\bundle.js'
    $built = if (Test-Path $bundle) { (Get-Item $bundle).LastWriteTime } else { $null }
    $sources = @(Get-ChildItem (Join-Path $dir 'src') -Recurse -File) + @(Get-ChildItem $dir -File |
        Where-Object { $_.Name -in 'package.json', 'webpack.config.js', 'MANUAL.md' })
    $newest = ($sources | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime
    if ($built -and $built -ge $newest) { return }
    $why = if ($built) { 'sources changed since the last build' } else { 'not built yet' }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        if ($built) { Write-Host "[!] $App\public\dist\bundle.js is out of date ($why); install Node.js, then: cd $App; npm install; npm run build"; return }
        throw "$App\public\dist\bundle.js not built and npm not found. Install Node.js, then: cd $App; npm install; npm run build"
    }
    Write-Host "[*] Building $App ($why)..."
    Push-Location $dir
    try {
        if (-not (Test-Path 'node_modules')) { & npm install; if ($LASTEXITCODE -ne 0) { throw "npm install in $App failed" } }
        & npm run build; if ($LASTEXITCODE -ne 0) { throw "npm run build in $App failed" }
    } finally { Pop-Location }
}

# Run a named container in the foreground; a container left from an interrupted run (it would
# hold the port) is removed first. -it so Ctrl+C reaches the server and the container stops.
function Invoke-WebContainer([string]$Name, [string[]]$RunArgs) {
    if (& docker ps -aq --filter "name=^$Name$") { & docker rm -f $Name | Out-Null }
    $tty = if (-not [Console]::IsInputRedirected) { @('-it') } else { @() }
    Invoke-Docker (@('run', '--rm', '--name', $Name) + $tty + $RunArgs)
}

function Step-Masks {
    # Mask UI: SAM 2 server (ultralytics container, GPU) + the browser app from masker/.
    # Draft masks live in workspace\masks_ui; Save in the UI writes them to the mask folder
    # (workspace\masks, or -MaskPath) that OpenMVS reads, moving the old masks to <folder>_prev_<time>.
    $ws = Join-Path $Root 'workspace'
    if (-not (Test-Path (Join-Path $ws 'dense\images'))) { throw 'workspace\dense\images not found. Run: .\photogram.ps1 colmap' }
    $out = if ($MaskPath) { $MaskPath } else { 'workspace\masks' }
    $outInContainer = '/data/' + ($out.Trim('\', '/') -replace '\\', '/')
    $static = '/repo/masker/public'
    Update-WebBuild 'masker'
    New-Item -ItemType Directory -Force -Path (Join-Path $ws 'models'), (Join-Path $ws 'masks_ui') | Out-Null
    Banner "Mask UI (SAM 2, $MaskImage) -> http://localhost:$MaskPort"
    Write-Host "[i] Draft: workspace\masks_ui. Save writes to $out. Stop: Ctrl+C (or docker stop photogram-masks)."
    Invoke-WebContainer 'photogram-masks' ($GpuArgs + @('--shm-size=4g',
        '-p', "${MaskPort}:8765", '-v', "${Root}:/data", '-v', "${RepoRoot}:/repo:ro", '-w', '/data/workspace/models',
        $MaskImage, 'python3', '/repo/scripts/masks/mask_server.py', '--images', '/data/workspace/dense/images',
        '--work', '/data/workspace/masks_ui', '--out', $outInContainer, '--static', $static))
}

function Step-Viewer {
    # 3D viewer / editor (viewer\): static files served by nginx. Models are opened from disk in the
    # browser (Load: workspace\output\model.obj + .mtl + texture, or a saved .glb).
    Update-WebBuild 'viewer'
    Banner "Viewer -> http://localhost:$ViewerPort"
    Write-Host '[i] Load: workspace\output\model.obj + model.mtl + texture (select together). Stop: Ctrl+C (or docker stop photogram-viewer).'
    Write-Host '    Dev server with hot reload: cd viewer; npm start -> http://localhost:3000'
    Invoke-WebContainer 'photogram-viewer' @('-p', "${ViewerPort}:80",
        '-v', "$(Join-Path $RepoRoot 'viewer\public'):/usr/share/nginx/html:ro", $ViewerImage)
}

switch ($Command) {
    'setup'   { Step-Setup }
    'masks'   { Step-Masks }
    'viewer'  { Step-Viewer }
    'gpu'     { Step-Gpu }
    'frames'  { Step-Frames }
    'colmap'  { Step-Colmap }
    'txt'     { Step-Txt }
    'openmvs' { Step-OpenMvs }
    'all'     { Step-Frames; Step-Colmap; Step-OpenMvs; Banner 'DONE: workspace\output\model.obj' }
}
