"""Build CleanFrame and sign it with the certificates in .local/samsung, the way Samsung's own tools do."""
import base64
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote
import zipfile

DSIG = 'http://www.w3.org/2000/09/xmldsig#'


def reference(uri, digest, transform=''):
    return (f'<Reference URI="{uri}">\n{transform}'
            '<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod>\n'
            f'<DigestValue>{base64.b64encode(digest).decode()}</DigestValue>\n</Reference>\n')


def properties(name, role):
    """The signature's own facts. The same text is hashed (with its namespace) and written to the file."""
    return ('><SignatureProperties xmlns:dsp="http://www.w3.org/2009/xmldsig-properties">'
            f'<SignatureProperty Id="profile" Target="#{name}"><dsp:Profile URI="http://www.w3.org/ns/widgets-digsig#profile"></dsp:Profile></SignatureProperty>'
            f'<SignatureProperty Id="role" Target="#{name}"><dsp:Role URI="http://www.w3.org/ns/widgets-digsig#role-{role}"></dsp:Role></SignatureProperty>'
            f'<SignatureProperty Id="identifier" Target="#{name}"><dsp:Identifier></dsp:Identifier></SignatureProperty>'
            '</SignatureProperties></Object>')


def property_digest(name, role):
    return hashlib.sha256(f'<Object xmlns="{DSIG}" Id="prop"{properties(name, role)}'.encode()).digest()


def signature(name, role, files, folder):
    references = ''.join(reference(quote(path, safe="!'()*-._~"), hashlib.sha256(data).digest())
                         for path, data in sorted(files.items()))
    references += reference('#prop', property_digest(name, role),
                            '<Transforms>\n<Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform>\n</Transforms>\n')
    body = ('>\n<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>\n'
            '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod>\n'
            f'{references}</SignedInfo>')
    signed = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', str(folder / f'{role}.key')],
                            input=f'<SignedInfo xmlns="{DSIG}"{body}'.encode(), capture_output=True)
    if signed.returncode:
        raise ValueError('OpenSSL could not sign the app.')
    certificates = ''
    for file in [f'{role}.pem', f'{role}-ca.pem']:
        pem = re.search(r'-----BEGIN CERTIFICATE-----\s*(.+?)\s*-----END', (folder / file).read_text(), re.S)
        certificates += '<X509Certificate>' + pem[1].replace('\r', '') + '</X509Certificate>\n'
    return (f'<Signature xmlns="{DSIG}" Id="{name}">\n<SignedInfo{body}\n'
            f'<SignatureValue>{base64.b64encode(signed.stdout).decode()}</SignatureValue>'
            f'<KeyInfo><X509Data>\n{certificates}</X509Data>\n</KeyInfo>\n'
            f'<Object Id="prop"{properties(name, role)}\n</Signature>\n').encode()


def main(root):
    sys.path.insert(0, str(root / 'scripts'))
    from font_assets import write_widget_archive
    from local_config import load_settings
    from private_files import check_signed_widget

    identity, folder, dist = load_settings(root)['identity'], root / '.local/samsung', root / 'dist'
    dist.mkdir(exist_ok=True)
    unsigned, ready = dist / 'CleanFrame-unsigned.wgt', dist / 'CleanFrame-ready.wgt'
    write_widget_archive(unsigned, root=root, identity=identity)
    with zipfile.ZipFile(unsigned) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    files['author-signature.xml'] = signature('AuthorSignature', 'author', files, folder)
    files['signature1.xml'] = signature('DistributorSignature', 'distributor', files, folder)
    with zipfile.ZipFile(ready, 'w', zipfile.ZIP_DEFLATED, allowZip64=False) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    check_signed_widget(ready, identity)
    os.replace(ready, dist / 'CleanFrame.wgt')


if __name__ == '__main__':
    try:
        main(Path(sys.argv[1]).resolve())
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error)) from None
