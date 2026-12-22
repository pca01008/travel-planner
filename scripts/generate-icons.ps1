# Canyon uses SVG polygons. Other trips normalize a 512px raster master and resize to 180/192.
param([string[]]$Slug = @('us-west-2027', 'bali-2027'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Write-CanyonIcon {
  param($Graphics, $Mark, [int]$IconSize)
  $Graphics.Clear([Drawing.ColorTranslator]::FromHtml($Mark.rect.fill))
  $Graphics.ScaleTransform($IconSize / 100.0, $IconSize / 100.0)
  foreach ($shape in @($Mark.circle) + $Mark.polygon) {
    $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($shape.fill))
    try {
      if ($shape.LocalName -eq 'circle') {
        $radius = [single]$shape.r
        $Graphics.FillEllipse($brush, [single]$shape.cx - $radius, [single]$shape.cy - $radius, 2 * $radius, 2 * $radius)
      } else {
        $points = foreach ($pair in $shape.points.Split(' ')) {
          $x, $y = $pair.Split(',')
          [Drawing.PointF]::new($x, $y)
        }
        $Graphics.FillPolygon($brush, [Drawing.PointF[]]$points)
      }
    } finally { $brush.Dispose() }
  }
}

function Read-MasterBitmap {
  param([string]$Path)
  $bytes = [IO.File]::ReadAllBytes($Path)
  $stream = [IO.MemoryStream]::new($bytes)
  try {
    $image = [Drawing.Image]::FromStream($stream)
    try {
      if ($image.Width -ne 512 -or $image.Height -ne 512) {
        throw "Master icon must be 512x512: $Path ($($image.Width)x$($image.Height))"
      }
      return [Drawing.Bitmap]::new($image)
    } finally { $image.Dispose() }
  } finally { $stream.Dispose() }
}

foreach ($trip in $Slug) {
  $iconDirectory = Join-Path $PSScriptRoot "../src/trips/$trip/icons"
  if (-not (Test-Path -LiteralPath $iconDirectory)) {
    throw "Icon directory not found for trip '$trip': $iconDirectory"
  }
  $master = $null
  $mark = $null
  try {
    if ($trip -eq 'us-west-2027') {
      $mark = ([xml](Get-Content -Raw -LiteralPath (Join-Path $iconDirectory 'icon.svg'))).svg
    } else {
      $master = Read-MasterBitmap (Join-Path $iconDirectory 'icon-512.png')
    }
    foreach ($iconSize in @(180, 192, 512)) {
      $bitmap = [Drawing.Bitmap]::new($iconSize, $iconSize, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
      $graphics = [Drawing.Graphics]::FromImage($bitmap)
      try {
        if ($master) {
          if ($iconSize -eq 512) {
            $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
            $graphics.DrawImage($master, 0, 0, 512, 512)
          } else {
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::Half
            $graphics.Clear($master.GetPixel(0, 0))
            $graphics.DrawImage($master, 0, 0, $iconSize, $iconSize)
          }
        } else {
          $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
          Write-CanyonIcon $graphics $mark $iconSize
        }
        $filename = if ($iconSize -eq 180) { 'apple-touch-icon.png' } else { "icon-$iconSize.png" }
        $bitmap.Save((Join-Path $iconDirectory $filename), [Drawing.Imaging.ImageFormat]::Png)
      } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
      }
    }
  } finally {
    if ($master) { $master.Dispose() }
  }
}
