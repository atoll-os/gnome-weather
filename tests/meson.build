
gjs_console = find_program(gjs.get_variable(pkgconfig: 'gjs_console'))
glib_compile_schemas = find_program('glib-compile-schemas')
test_schemas = custom_target(
  'test-schemas',
  input: '../data/org.gnome.Weather.gschema.xml',
  output: 'gschemas.compiled',
  command: [glib_compile_schemas, '--targetdir', '@OUTDIR@', meson.project_source_root() / 'data'],
  build_by_default: true,
)
test_env = {
  'GSETTINGS_BACKEND': 'memory',
  'GSETTINGS_SCHEMA_DIR': meson.current_build_dir(),
  'TZ': 'UTC',
}
test_args = [
  '-m',
  files('run.js'),
  application_sources.full_path(),
  data_resources.full_path(),
]

test(
  'data',
  gjs_console,
  args: test_args + ['data'],
  env: test_env,
  depends: [application_sources, data_resources, test_schemas],
)

xvfb_run = find_program('xvfb-run', required: false)
if xvfb_run.found()
  test(
    'words',
    xvfb_run,
    args: [
      '-a',
      executable(
        'words',
        'words.c',
        c_args: '-DGETTEXT_PACKAGE="@0@"'.format(weather_id),
        dependencies: dependency('libadwaita-1'),
      ),
    ],
    env: {
      'GDK_BACKEND': 'x11',
      'GSK_RENDERER': 'cairo',
      'LOCALEDIR': meson.project_build_root() / 'po',
    },
  )

  test(
    'widgets',
    xvfb_run,
    args: ['-a', gjs_console] + test_args + ['widgets'],
    env: test_env + {
      'GDK_BACKEND': 'x11',
      'GSK_RENDERER': 'cairo',
      'GTK_A11Y': 'none',
    },
    depends: [application_sources, data_resources, test_schemas],
  )

  if priel.found()
    test(
      'pane',
      xvfb_run,
      args: ['-a', gjs_console] + test_args + ['pane'],
      env: test_env + {
        'GDK_BACKEND': 'x11',
        'GSK_RENDERER': 'cairo',
        'GTK_A11Y': 'none',
      },
      timeout: 120,
      depends: [application_sources, data_resources, test_schemas],
    )
  endif
endif
