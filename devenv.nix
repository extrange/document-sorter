{
  pkgs,
  config,
  ...
}:

let
  backendDir = "${config.devenv.root}/backend";
  frontendDir = "${config.devenv.root}/frontend";
  lddPath = pkgs.lib.makeLibraryPath [
    pkgs.stdenv.cc.cc.lib
    pkgs.libGL
    pkgs.glib
    pkgs.zlib
    pkgs.fontconfig
    pkgs.freetype
  ];
in
{
  name = "document-sorter";

  languages.python = {
    enable = true;
    package = pkgs.python312;
    directory = "backend";
    manylinux.enable = true;
    uv = {
      enable = true;
      sync = {
        enable = true;
        allGroups = true;
      };
    };
  };

  languages.javascript = {
    enable = true;
    directory = "frontend";
    npm = {
      enable = true;
      install.enable = true;
    };
  };

  packages = (
    with pkgs;
    [
      bash
      curl
      git
      ghostscript
      pkgs."poppler-utils"
      qpdf
      unzip
      zip
      fontconfig
      freetype
      libGL
      glib
      zlib
      stdenv.cc.cc.lib
      ruff
    ]
  );

  env = {
    DOCSORTER_DATA_DIR = "${config.devenv.root}/data";
    DOCSORTER_FRONTEND_DIST = "${config.devenv.root}/frontend/dist";
    LD_LIBRARY_PATH = lddPath;
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK = "True";
  };

  enterShell = ''
    git config --local core.hooksPath .git/hooks >/dev/null 2>&1 || true
  '';

  processes = {
    backend = {
      exec = "cd ${backendDir} && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload";
      ready.http.get = {
        host = "127.0.0.1";
        port = 8000;
        path = "/api/health";
      };
    };

    frontend = {
      exec = "cd ${frontendDir} && npm run dev -- --host 0.0.0.0 --port 5173";
      ready.http.get = {
        host = "127.0.0.1";
        port = 5173;
        path = "/";
      };
    };
  };

  scripts = {
    test.exec = ''
      cd ${backendDir} && uv run pytest
    '';
    lint.exec = ''
      cd ${backendDir} && uv run ruff check .
      cd ${frontendDir} && npm run lint
    '';
    typecheck.exec = ''
      cd ${frontendDir} && npm run typecheck
    '';
    ocr-smoke.exec = ''
      cd ${backendDir} && PYTHONPATH=. uv run python scripts/ocr_smoke.py "$@"
    '';
    benchmark-ocr.exec = ''
      cd ${backendDir} && PYTHONPATH=. uv run python scripts/benchmark_ocr.py "$@"
    '';
    gpu-server.exec = ''
      cd ${backendDir}
      for dir in /usr/lib64 /usr/lib/x86_64-linux-gnu /run/opengl-driver/lib; do
        if [ -e "$dir/libcuda.so.1" ]; then
          export LD_LIBRARY_PATH="$LD_LIBRARY_PATH:$dir"
        fi
      done
      NVIDIA_LIBS="$(find ${config.devenv.root}/.devenv/state/venv/lib/python3.12/site-packages/nvidia -type d -name lib 2>/dev/null | paste -sd:)"
      if [ -n "$NVIDIA_LIBS" ]; then
        export LD_LIBRARY_PATH="$NVIDIA_LIBS:$LD_LIBRARY_PATH"
      fi
      export DOCSORTER_OCR_DEVICE="''${DOCSORTER_OCR_DEVICE:-gpu:0}"
      exec ${config.devenv.root}/.devenv/state/venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
    '';
  };

  git-hooks.hooks = {
    check-yaml.enable = true;
    check-json.enable = true;
    nixfmt.enable = true;
    prettier.enable = true;

    ruff = {
      enable = true;
      name = "ruff check";
      entry = "${pkgs.ruff}/bin/ruff check --fix --config ${backendDir}/pyproject.toml ${backendDir}";
      language = "system";
      files = "\\.py$";
      pass_filenames = false;
    };

    ruff-format = {
      enable = true;
      name = "ruff format";
      entry = "${pkgs.ruff}/bin/ruff format --config ${backendDir}/pyproject.toml ${backendDir}";
      language = "system";
      files = "\\.py$";
      pass_filenames = false;
    };
  };
}
